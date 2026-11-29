import mongoose from 'mongoose';
import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';

/** @typedef {{collection: string, id: any}} CoordinationWork */

/** @param {Date} at @returns {AsyncGenerator<CoordinationWork>} */
export async function* coordinationWork(at) {
  const db = await connectDatabase();
  for (const [collection, filter] of [
    ['actor_states', { mode: 'searching', 'search.leaseUntil': { $lte: at } }],
    ['match_proposals', { status: 'pending', expiresAt: { $lte: at } }],
    ['invitations', { status: 'open', expiresAt: { $lte: at } }],
    ['invite_requests', { status: 'pending' }],
  ]) {
    const cursor = db
      .collection(/** @type {string} */ (collection))
      .find(/** @type {any} */ (filter))
      .sort({ _id: 1 });
    try {
      for await (const doc of cursor) {
        if (collection === 'invite_requests') {
          const invitation = await db
            .collection('invitations')
            .findOne({ _id: doc.invitationId });
          if (
            doc.expiresAt > at &&
            invitation?.status === 'open' &&
            invitation.expiresAt > at
          )
            continue;
        }
        yield { collection: /** @type {string} */ (collection), id: doc._id };
      }
    } finally {
      await cursor.close();
    }
  }
  const states = db.collection('actor_states').find({
    mode: { $in: ['proposed', 'inviting', 'requestingInvite', 'inSession'] },
  });
  try {
    for await (const state of states) {
      if (await reservationEnded(db, state, at))
        yield { collection: 'actor_states', id: state._id };
    }
  } finally {
    await states.close();
  }
}

/** @param {any} db @param {any} state @param {Date} at @param {import('mongoose').ClientSession} [session] */
async function reservationEnded(db, state, at, session) {
  if (!mongoose.isObjectIdOrHexString(state.resourceId)) return false;
  const collection = {
    proposed: 'match_proposals',
    inviting: 'invitations',
    requestingInvite: 'invite_requests',
    inSession: 'practice_sessions',
  }[/** @type {'proposed'} */ (state.mode)];
  if (!collection) return false;
  const resource = await db
    .collection(collection)
    .findOne(
      { _id: new mongoose.Types.ObjectId(state.resourceId) },
      { session },
    );
  if (!resource) return true;
  if (state.mode === 'inSession') return resource.status === 'ended';
  if (state.mode === 'inviting') return resource.status !== 'open';
  if (state.mode === 'proposed') return resource.status !== 'pending';
  if (resource.status !== 'pending') return true;
  const invitation = await db
    .collection('invitations')
    .findOne({ _id: resource.invitationId }, { session });
  return (
    !invitation ||
    invitation.status !== 'open' ||
    invitation.expiresAt <= at ||
    resource.expiresAt <= at
  );
}

/** @param {CoordinationWork} work @param {Date} at */
export async function reconcileCoordination(work, at) {
  return withTransaction(async (session) => {
    const db = await connectDatabase();
    const collection = db.collection(work.collection);
    const doc = await collection.findOne({ _id: work.id }, { session });
    if (!doc) return;
    /** @param {string} actorKey @param {string} mode @param {any} resourceId */
    const release = async (actorKey, mode, resourceId) => {
      await db.collection('actor_states').updateOne(
        /** @type {any} */ ({
          _id: actorKey,
          mode,
          resourceId: String(resourceId),
        }),
        {
          $set: { mode: 'idle', updatedAt: at },
          $unset: { resourceId: '', search: '' },
          $inc: { version: 1 },
        },
        { session },
      );
    };
    if (work.collection === 'actor_states') {
      if (doc.mode !== 'searching') {
        if (await reservationEnded(db, doc, at, session))
          await release(String(doc._id), doc.mode, doc.resourceId);
        return;
      }
      if (doc.mode !== 'searching' || !(doc.search?.leaseUntil <= at)) return;
      await collection.updateOne(
        {
          _id: doc._id,
          mode: 'searching',
          version: doc.version,
          'search.requestId': doc.search.requestId,
        },
        {
          $set: { mode: 'idle', updatedAt: at },
          $unset: { resourceId: '', search: '' },
          $inc: { version: 1 },
        },
        { session },
      );
      return;
    }
    if (work.collection === 'match_proposals') {
      if (doc.status !== 'pending' || !(doc.expiresAt <= at)) return;
      await collection.updateOne(
        { _id: doc._id, status: 'pending', version: doc.version },
        { $set: { status: 'expired', updatedAt: at }, $inc: { version: 1 } },
        { session },
      );
      for (const participant of doc.participants)
        await release(participant.actorKey, 'proposed', doc._id);
      return;
    }
    if (work.collection === 'invitations') {
      if (doc.status !== 'open' || !(doc.expiresAt <= at)) return;
      await collection.updateOne(
        { _id: doc._id, status: 'open', version: doc.version },
        { $set: { status: 'expired', updatedAt: at }, $inc: { version: 1 } },
        { session },
      );
      await release(doc.hostKey, 'inviting', doc._id);
      // Requests are separate work items; never fan out an unbounded invitation here.
      return;
    }
    if (doc.status !== 'pending') return;
    const invitation = await db
      .collection('invitations')
      .findOne({ _id: doc.invitationId }, { session });
    if (
      doc.expiresAt > at &&
      invitation?.status === 'open' &&
      invitation.expiresAt > at
    )
      return;
    await collection.updateOne(
      { _id: doc._id, status: 'pending', version: doc.version },
      { $set: { status: 'expired', updatedAt: at }, $inc: { version: 1 } },
      { session },
    );
    await release(doc.requesterKey, 'requestingInvite', doc._id);
    if (
      doc.requesterKey.startsWith('guest:') &&
      mongoose.isObjectIdOrHexString(doc.requesterKey.slice(6))
    ) {
      await db.collection('guest_sessions').updateOne(
        {
          _id: new mongoose.Types.ObjectId(doc.requesterKey.slice(6)),
          invitationId: doc.invitationId,
          status: 'waiting',
        },
        {
          $set: { status: 'expired', cleanupState: 'pending', updatedAt: at },
          $inc: { version: 1 },
        },
        { session },
      );
    }
  });
}
