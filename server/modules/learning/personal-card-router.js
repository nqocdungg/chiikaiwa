import { Router } from 'express';
import { createValidationError } from '../../middleware/http-error.js';
import { requireAuth } from '../../middleware/auth.js';
import { enforceWriteRateLimit } from '../../middleware/rate-limit.js';
import {
  AUTH_COOKIE_NAME,
  GUEST_COOKIE_NAME,
  parseCookies,
} from '../../middleware/cookies.js';
import { resolveIdentityFromCookies } from '../identity/identity-service.js';
import { validateIdempotencyKey } from '../invitations/invitation-validation.js';
import {
  fields,
  textField,
  version,
  page,
  cardKey,
  validateObjectId,
} from './personal-card-validation.js';
import {
  addDeckCard,
  cleanupDeck,
  cleanupManualCard,
  createDeck,
  createManualCard,
  deleteDeck,
  deleteManualCard,
  listDeckCards,
  listDecks,
  listManualCards,
  readManualCard,
  removeDeckCard,
  updateDeck,
  updateManualCard,
} from './personal-card-service.js';

/** @param {import('express').Request} request @param {import('express').Response} response */
async function write(request, response) {
  const identity = response.locals.identity;
  const operationId = validateIdempotencyKey(request.get('Idempotency-Key'));
  await enforceWriteRateLimit({ actorOrIpKey: identity.actorKey });
  const cookies = parseCookies(request.headers.cookie);
  return {
    identity,
    operationId,
    getIdentity: () =>
      resolveIdentityFromCookies({
        authCookie: cookies[AUTH_COOKIE_NAME],
        guestCookie: cookies[GUEST_COOKIE_NAME],
      }),
  };
}

/** @param {import('express').Response} response @param {unknown} data @param {number} [status] */
const send = (response, data, status = 200) =>
  response.status(status).json({ data, meta: response.locals.meta });
/** @param {import('express').Request} request */
const deckId = (request) => validateObjectId(request.params.id);
/** @param {import('express').Request} request */
const key = (request) => cardKey(request.params.cardKey);
/** @param {import('express').Request} request */
const deletionVersion = (request) =>
  version(
    fields(request.query, ['expectedVersion'], 'query').expectedVersion,
    true,
  );

/** @param {((promise: Promise<void>) => void) | undefined} scheduleCleanup @param {Promise<void>} task */
function schedule(scheduleCleanup, task) {
  const guarded = task.catch((error) => {
    console.error('Personal card cleanup failed:', error);
  });
  try {
    scheduleCleanup?.(guarded);
  } catch {
    // The request has committed; list reads can retry cleanup later.
  }
}

/** @param {{scheduleCleanup?: (promise: Promise<void>) => void}} [options] */
export function createPersonalDeckRouter({ scheduleCleanup } = {}) {
  const router = Router();
  router.use(requireAuth(['U']));
  router.get('/', async (request, response) =>
    send(
      response,
      await listDecks(response.locals.identity, page(request.query)),
    ),
  );
  router.post('/', async (request, response) => {
    const body = fields(request.body, ['name']);
    send(
      response,
      await createDeck(
        await write(request, response),
        textField(body.name, 'name', 100),
      ),
      201,
    );
  });
  router.patch('/:id', async (request, response) => {
    const body = fields(request.body, ['expectedVersion', 'name']);
    send(
      response,
      await updateDeck(
        await write(request, response),
        deckId(request),
        version(body.expectedVersion),
        textField(body.name, 'name', 100),
      ),
    );
  });
  router.delete('/:id', async (request, response) => {
    const id = deckId(request);
    const data = await deleteDeck(
      await write(request, response),
      id,
      deletionVersion(request),
    );
    schedule(
      scheduleCleanup,
      cleanupDeck(id, response.locals.identity.actorKey),
    );
    send(response, data, 202);
  });
  router.get('/:id/cards', async (request, response) =>
    send(
      response,
      await listDeckCards(
        response.locals.identity,
        deckId(request),
        page(request.query),
      ),
    ),
  );
  router.put('/:id/cards/:cardKey', async (request, response) => {
    const body = fields(request.body, ['expectedVersion']);
    send(
      response,
      await addDeckCard(
        await write(request, response),
        deckId(request),
        key(request),
        version(body.expectedVersion),
      ),
    );
  });
  router.delete('/:id/cards/:cardKey', async (request, response) => {
    await removeDeckCard(
      await write(request, response),
      deckId(request),
      key(request),
      deletionVersion(request),
    );
    response.status(204).end();
  });
  return router;
}

/** @param {{scheduleCleanup?: (promise: Promise<void>) => void}} [options] */
export function createManualCardRouter({ scheduleCleanup } = {}) {
  const router = Router();
  router.use(requireAuth(['U']));
  router.get('/', async (request, response) =>
    send(
      response,
      await listManualCards(response.locals.identity, page(request.query)),
    ),
  );
  router.post('/', async (request, response) => {
    const body = fields(request.body, ['front', 'back']);
    send(
      response,
      await createManualCard(
        await write(request, response),
        textField(body.front, 'front', 2000, false),
        textField(body.back, 'back', 2000, false),
      ),
      201,
    );
  });
  router.get('/:id', async (request, response) =>
    send(
      response,
      await readManualCard(response.locals.identity, deckId(request)),
    ),
  );
  router.patch('/:id', async (request, response) => {
    const body = fields(request.body, ['expectedVersion', 'front', 'back']);
    const changes = {
      ...(body.front !== undefined && {
        front: textField(body.front, 'front', 2000, false),
      }),
      ...(body.back !== undefined && {
        back: textField(body.back, 'back', 2000, false),
      }),
    };
    if (!Object.keys(changes).length)
      throw createValidationError([
        {
          path: 'body',
          code: 'INVALID_FIELD',
          message: 'Cần ít nhất một trường để sửa.',
        },
      ]);
    send(
      response,
      await updateManualCard(
        await write(request, response),
        deckId(request),
        version(body.expectedVersion),
        changes,
      ),
    );
  });
  router.delete('/:id', async (request, response) => {
    const id = deckId(request);
    const data = await deleteManualCard(
      await write(request, response),
      id,
      deletionVersion(request),
    );
    schedule(
      scheduleCleanup,
      cleanupManualCard(id, response.locals.identity.actorKey),
    );
    send(response, data, 202);
  });
  return router;
}
