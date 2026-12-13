import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceWriteRateLimit } from '../../middleware/rate-limit.js';
import { connectDatabase } from '../../persistence/database.js';
import { reconcileActorSessionMedia } from '../sessions/media-cleanup-service.js';
import {
  getActorCoordination,
  runIdempotentOperation,
} from '../coordination/coordination-service.js';
import {
  validateCreateInvitationInput,
  validateExpectedVersion,
  validateIdempotencyKey,
  validateInviteResponseInput,
  validateObjectId,
} from '../invitations/invitation-validation.js';
import { validateCriteria } from './matching-criteria.js';
import {
  activeUser,
  startSearch,
  cancelSearch,
  heartbeat,
  changeProposal,
  loadProposal,
  proposalDto,
  reconcileMatching,
} from './matching-service.js';

export function createMatchingRouter() {
  const router = express.Router();
  router.use(requireAuth(['U']), async (req, res, next) => {
    if (req.method !== 'GET' && !req.path.endsWith('/heartbeat'))
      await enforceWriteRateLimit({
        actorOrIpKey: res.locals.identity.actorKey,
      });
    await reconcileMatching(res.locals.identity.actorKey);
    next();
  });
  /** @param {import('express').Request} req @param {string} actorKey @param {any} payload @param {(session:any)=>Promise<any>} apply */
  async function write(req, actorKey, payload, apply) {
    const db = await connectDatabase();
    await runIdempotentOperation({
      actorKey,
      method: req.method,
      path: req.baseUrl + req.path,
      operationId: validateIdempotencyKey(req.get('Idempotency-Key')),
      payload,
      authorize: async ({ session }) => {
        await activeUser(db, actorKey, session);
      },
      execute: async ({ session }) => {
        await apply(session);
        return { value: null };
      },
      replay: async () => null,
    });
  }
  /** @param {import('express').Request} req */
  function version(req) {
    const raw = req.query.expectedVersion;
    return validateExpectedVersion(
      typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw,
    );
  }
  router.post('/searches', async (req, res) => {
    const key = res.locals.identity.actorKey,
      criteria = validateCriteria(req.body);
    await reconcileActorSessionMedia(key, new Date());
    await write(req, key, criteria, (s) => startSearch(key, criteria, s));
    res
      .status(201)
      .json({ data: await getActorCoordination(key), meta: res.locals.meta });
  });
  router.post('/searches/:id/heartbeat', async (req, res) => {
    validateCreateInvitationInput(req.body);
    res.json({
      data: await heartbeat(
        res.locals.identity.actorKey,
        validateObjectId(req.params.id),
      ),
      meta: res.locals.meta,
    });
  });
  router.delete('/searches/:id', async (req, res) => {
    const key = res.locals.identity.actorKey,
      id = validateObjectId(req.params.id),
      expectedVersion = version(req);
    await write(req, key, { expectedVersion }, (s) =>
      cancelSearch(key, id, expectedVersion, s),
    );
    res.sendStatus(204);
  });
  router.get('/proposals/:id', async (req, res) => {
    const key = res.locals.identity.actorKey;
    res.json({
      data: proposalDto(
        await loadProposal(key, validateObjectId(req.params.id)),
        key,
      ),
      meta: res.locals.meta,
    });
  });
  router.post('/proposals/:id/responses', async (req, res) => {
    const key = res.locals.identity.actorKey,
      id = validateObjectId(req.params.id),
      body = validateInviteResponseInput(req.body);
    await write(req, key, body, (s) =>
      changeProposal(key, id, body.expectedVersion, body.decision, s),
    );
    res.json({
      data: proposalDto(await loadProposal(key, id), key),
      meta: res.locals.meta,
    });
  });
  router.delete('/proposals/:id', async (req, res) => {
    const key = res.locals.identity.actorKey,
      id = validateObjectId(req.params.id),
      expectedVersion = version(req);
    await write(req, key, { expectedVersion }, (s) =>
      changeProposal(key, id, expectedVersion, 'cancel', s),
    );
    res.sendStatus(204);
  });
  return router;
}
