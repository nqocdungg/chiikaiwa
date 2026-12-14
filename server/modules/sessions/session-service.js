import mongoose from 'mongoose';
import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';
import { AppError } from '../../middleware/http-error.js';
import { runIdempotentOperation } from '../coordination/coordination-service.js';
import {
  guestExpired,
  resolveGuestTrialDeadline,
} from '../learning/guest-write-guard.js';
import {
  reconcileSessionDeadline,
  endSession,
} from './session-lifecycle-service.js';
import { projectSession } from './session-projection.js';
import { reconcileMediaPresence } from './session-reconcile-service.js';
import { reconcileScreenShare } from './screen-share-service.js';
import {
  cleanupSessionMedia,
  finishSessionEffects,
} from './media-cleanup-service.js';

/** @typedef {Awaited<ReturnType<typeof import('../identity/identity-service.js').resolveIdentityFromCookies>>} Identity */

/** @param {unknown} id */
export function sessionObjectId(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{24}$/iu.test(id))
    throw new AppError({
      status: 400,
      code: 'MALFORMED_REQUEST',
      message: 'ID phiên không hợp lệ.',
    });
  return new mongoose.Types.ObjectId(id);
}

/** @param {any} id @param {Identity} identity @param {Date} at @param {import('mongoose').ClientSession} [session] */
export async function authorizedSession(id, identity, at, session) {
  const db = await connectDatabase();
  const doc = await db
    .collection('practice_sessions')
    .findOne({ _id: id, 'members.actorKey': identity.actorKey }, { session });
  if (!doc)
    throw new AppError({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: 'Không tìm thấy phiên.',
    });
  if (identity.kind === 'guest') {
    const guest = await db.collection('guest_sessions').findOne(
      {
        _id: identity.guestId,
        practiceSessionId: id,
      },
      { session },
    );
    if (!guest)
      throw new AppError({
        status: 404,
        code: 'RESOURCE_NOT_FOUND',
        message: 'Không tìm thấy phiên.',
      });
    const deadline = resolveGuestTrialDeadline(guest, doc);
    if (
      guest.revokedAt ||
      !['active', 'summary'].includes(guest.status) ||
      (guest.status === 'summary' && !deadline) ||
      (deadline && deadline.getTime() <= at.getTime())
    ) {
      throw guestExpired();
    }
  }
  return doc;
}

/** Commit expiry before a caller rejects its now-ended resource.
 * @param {any} id
 * @param {Identity} identity
 * @param {() => Date} now
 * @param {{waitForPresence?: boolean}} [options]
 */
export async function reconcileSession(
  id,
  identity,
  now = () => new Date(),
  { waitForPresence = false } = {},
) {
  const result = await withTransaction(async (session) => {
    const before = await authorizedSession(id, identity, now(), session);
    if (waitForPresence && before.status !== 'ended' && before.presenceCheck)
      return { pending: before };
    const doc = await reconcileSessionDeadline(before, now(), session);
    return { doc, changed: doc.version !== before.version };
  });
  if (result.pending) {
    const reconciled = await reconcileMediaPresence(result.pending, now);
    if (reconciled.version !== result.pending.version)
      await finishSessionEffects(reconciled);
    return reconcileSession(id, identity, now, { waitForPresence });
  }
  const { doc, changed } = result;
  if (changed) await finishSessionEffects(doc);
  else if (doc.status === 'ended') await cleanupSessionMedia(id);
  return doc;
}

/** @param {any} id @param {Identity} identity @param {() => Date} now */
export async function reconcileRoomSession(
  id,
  identity,
  now = () => new Date(),
) {
  const before = await authorizedSession(id, identity, now());
  const after = await reconcileMediaPresence(before, now);
  if (after.version !== before.version) await finishSessionEffects(after);
  await reconcileScreenShare(
    await reconcileSession(id, identity, now, { waitForPresence: true }),
  );
}

/** @param {{sessionId: string, getIdentity: () => Promise<Identity>, now?: () => Date}} input */
export async function readSession({
  sessionId,
  getIdentity,
  now = () => new Date(),
}) {
  const id = sessionObjectId(sessionId);
  const identity = await getIdentity();
  await reconcileRoomSession(id, identity, now);
  return sessionSnapshot(id, await getIdentity(), now);
}

/** Read the session, its cards and revisions from the same authoritative snapshot.
 * @param {any} id @param {Identity} identity @param {() => Date} now
 * @returns {Promise<{data: Awaited<ReturnType<typeof projectSession>>, at: Date}>}
 */
async function sessionSnapshot(id, identity, now, waitForPresence = true) {
  const snapshot = await withTransaction(async (session) => {
    const at = now();
    const before = await authorizedSession(id, identity, at, session);
    if (waitForPresence && before.status !== 'ended' && before.presenceCheck)
      return { pending: before };
    const doc = await reconcileSessionDeadline(before, at, session);
    return {
      data: await projectSession(doc, identity.actorKey, at, session),
      at,
      doc,
      changed: doc.version !== before.version,
    };
  });
  if (snapshot.pending) {
    await reconcileSession(id, identity, now, { waitForPresence: true });
    return sessionSnapshot(id, identity, now, false);
  }
  if (snapshot.changed) await finishSessionEffects(snapshot.doc);
  // Expiry must stay committed even when this ends an already-expired trial.
  if (identity.kind === 'guest') await authorizedSession(id, identity, now());
  return { data: snapshot.data, at: snapshot.at };
}

/** @param {{sessionId: string, getIdentity: () => Promise<Identity>, operationId: string, now?: () => Date, effects?: typeof finishSessionEffects}} input */
export async function leaveSession({
  sessionId,
  getIdentity,
  operationId,
  now = () => new Date(),
  effects = finishSessionEffects,
}) {
  const id = sessionObjectId(sessionId);
  const identity = await getIdentity();
  /** @type {any} */ let doc;
  const presenceChanged = new Error('Presence check started during leave');
  for (;;) {
    // Commit deadlines before a later identity check can reject an expired guest.
    await reconcileSession(id, identity, now, { waitForPresence: true });
    try {
      await runIdempotentOperation({
        actorKey: identity.actorKey,
        method: 'POST',
        path: `/api/v1/sessions/${id}/leave`,
        operationId,
        payload: {},
        now: now(),
        authorize: async ({ session }) => {
          const current = await getIdentity();
          if (current.actorKey !== identity.actorKey)
            throw new AppError({
              status: 401,
              code: 'SESSION_EXPIRED',
              message: 'Danh tính đã thay đổi.',
            });
          doc = await authorizedSession(id, current, now(), session);
        },
        execute: async ({ session }) => {
          if (doc.status !== 'ended' && doc.presenceCheck)
            throw presenceChanged;
          doc = await reconcileSessionDeadline(doc, now(), session);
          doc = await endSession(
            doc,
            now(),
            'left',
            session,
            identity.actorKey,
          );
          return { resultRef: String(id), value: null };
        },
        replay: async () => null,
      });
      break;
    } catch (error) {
      // A poll acquired the lease after reconciliation. Release the transaction
      // before waiting, then retry the same intent and recheck membership.
      if (error !== presenceChanged) throw error;
    }
  }
  await effects(doc);
  const currentIdentity = await getIdentity();
  return sessionSnapshot(id, currentIdentity, now);
}
