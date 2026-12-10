import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';

export const GUEST_COLLECTIONS = [
  'session_personal',
  'saved_items',
  'saved_sources',
  'personal_decks',
  'deck_entries',
  'manual_cards',
  'card_progress',
  'review_logs',
  'quiz_attempts',
  'operation_receipts',
];

/** @typedef {{kind: 'guest' | 'deck' | 'card', root: any, collection: string, id: any, deadline?: Date, expired?: boolean, tag?: boolean}} CleanupWork */

/** @param {any} db @param {any} guest @param {Date} at @param {import('mongoose').ClientSession} [session] */
async function guestLifecycle(db, guest, at, session) {
  const actorKey = `guest:${guest._id}`;
  const trial = guest.practiceSessionId
    ? await db
        .collection('practice_sessions')
        .findOne(
          { _id: guest.practiceSessionId, 'members.actorKey': actorKey },
          { session },
        )
    : null;
  let deadline = guest.expiresAt instanceof Date ? guest.expiresAt : undefined;
  if (trial?.endedAt instanceof Date) {
    const endedDeadline = new Date(trial.endedAt.getTime() + 900_000);
    if (!deadline || endedDeadline < deadline) deadline = endedDeadline;
  }
  let expired =
    guest.status === 'expired' || Boolean(deadline && deadline <= at);
  if (['active', 'summary'].includes(guest.status) && !trial) expired = true;
  if (guest.status === 'waiting' && !guest.practiceSessionId) {
    const invitation = await db
      .collection('invitations')
      .findOne({ _id: guest.invitationId }, { session });
    const request = await db.collection('invite_requests').findOne(
      {
        invitationId: guest.invitationId,
        requesterKey: actorKey,
        status: 'pending',
        expiresAt: { $gt: at },
      },
      { session },
    );
    expired ||=
      !invitation ||
      invitation.status !== 'open' ||
      invitation.expiresAt <= at ||
      !request;
  }
  return { deadline, expired };
}

/** @param {any} db @param {string} collection @param {Record<string, any>} filter */
async function* ids(db, collection, filter) {
  const cursor = db
    .collection(collection)
    .find(filter, { projection: { _id: 1 } })
    .sort({ _id: 1 });
  try {
    for await (const doc of cursor) yield doc._id;
  } finally {
    await cursor.close();
  }
}

/** Each child document consumes its own budget slot, even for deadline assignment.
 * Parent guard writes serialize against all compliant learning mutations.
 * @param {Date} at @returns {AsyncGenerator<CleanupWork>}
 */
export async function* learningCleanupWork(at) {
  const db = await connectDatabase();
  const guests = db.collection('guest_sessions').find({}).sort({ _id: 1 });
  try {
    for await (const guest of guests) {
      const lifecycle = await guestLifecycle(db, guest, at);
      const { deadline, expired } = lifecycle;
      if (!deadline && !expired) continue;
      const status = expired ? 'expired' : 'summary';
      if (
        guest.status !== status ||
        (deadline && guest.expiresAt?.getTime() !== deadline.getTime())
      ) {
        yield {
          kind: 'guest',
          root: guest._id,
          collection: 'guest_sessions',
          id: guest._id,
          ...lifecycle,
        };
      }
      const ownerKey = `guest:${guest._id}`;
      for (const collection of GUEST_COLLECTIONS) {
        const owner =
          collection === 'operation_receipts'
            ? { actorKey: ownerKey }
            : { ownerKey };
        const filter = expired
          ? owner
          : {
              ...owner,
              $or: [
                { purgeAt: { $exists: false } },
                { purgeAt: null },
                { purgeAt: { $gt: deadline } },
              ],
            };
        for await (const id of ids(db, collection, filter)) {
          yield {
            kind: 'guest',
            root: guest._id,
            collection,
            id,
            tag: !expired,
            ...lifecycle,
          };
        }
      }
      if (expired)
        yield {
          kind: 'guest',
          root: guest._id,
          collection: 'guest_sessions',
          id: guest._id,
          ...lifecycle,
        };
    }
  } finally {
    await guests.close();
  }
  for (const [kind, collection] of /** @type {const} */ ([
    ['deck', 'personal_decks'],
    ['card', 'manual_cards'],
  ])) {
    const roots = db
      .collection(collection)
      .find({ status: 'deleting' })
      .sort({ _id: 1 });
    try {
      for await (const root of roots) {
        const filters = childFilters(kind, root);
        for (const [child, filter] of filters) {
          for await (const id of ids(db, child, filter))
            yield { kind, root: root._id, collection: child, id };
        }
        yield { kind, root: root._id, collection, id: root._id };
      }
    } finally {
      await roots.close();
    }
  }
}

/** @param {string} value */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @param {'deck' | 'card'} kind @param {any} root @returns {Array<[string, Record<string, any>]>} */
function childFilters(kind, root) {
  const { ownerKey } = root;
  if (kind === 'deck')
    return [['deck_entries', { ownerKey, deckId: root._id }]];
  const cardKey = `manual:${root._id}`;
  const cardId = escapeRegex(String(root._id));
  return [
    ['deck_entries', { ownerKey, cardKey }],
    ['card_progress', { ownerKey, cardKey }],
    ['review_logs', { ownerKey, cardKey }],
    [
      'operation_receipts',
      {
        actorKey: ownerKey,
        $or: [
          { resourceKey: `/me/manual-cards/${root._id}` },
          { resourceKey: `/api/v1/me/manual-cards/${root._id}` },
          {
            resourceKey: {
              $regex: `^/api/v1/me/decks/[^/]+/cards/manual(?:%3A|:)${cardId}$`,
              $options: 'i',
            },
          },
          { resultRef: String(root._id) },
          { resultRef: cardKey },
        ],
      },
    ],
  ];
}

/** @param {CleanupWork} work @param {Date} at */
export async function applyLearningCleanup(work, at) {
  return withTransaction(async (session) => {
    const db = await connectDatabase();
    const rootCollection =
      work.kind === 'guest'
        ? 'guest_sessions'
        : work.kind === 'deck'
          ? 'personal_decks'
          : 'manual_cards';
    const roots = db.collection(rootCollection);
    const root = await roots.findOne({ _id: work.root }, { session });
    if (!root) return;
    const ownerKey =
      work.kind === 'guest' ? `guest:${root._id}` : root.ownerKey;
    let tagDeadline = work.deadline;
    if (work.kind === 'guest') {
      const current = await guestLifecycle(db, root, at, session);
      tagDeadline = current.deadline;
      if (!current.expired && !current.deadline) return;
      if (work.expired && !current.expired) return;
      if (
        work.collection === rootCollection &&
        (root.status !== (current.expired ? 'expired' : 'summary') ||
          (current.deadline &&
            root.expiresAt?.getTime() !== current.deadline.getTime()))
      ) {
        await roots.updateOne(
          { _id: root._id, version: root.version },
          {
            $set: {
              status: current.expired ? 'expired' : 'summary',
              cleanupState: 'pending',
              ...(current.deadline && { expiresAt: current.deadline }),
              updatedAt: at,
            },
            $inc: { version: 1 },
          },
          { session },
        );
        return;
      }
      if (work.collection === rootCollection) {
        if (!current.expired) return;
        for (const collection of GUEST_COLLECTIONS) {
          const owner =
            collection === 'operation_receipts'
              ? { actorKey: ownerKey }
              : { ownerKey };
          if (
            await db
              .collection(collection)
              .findOne(owner, { session, projection: { _id: 1 } })
          )
            return 'deferred';
        }
        // Never erase a reservation for a live shared session or a pending invitation.
        const state = await db
          .collection('actor_states')
          .findOne(/** @type {any} */ ({ _id: ownerKey }), { session });
        if (state && state.mode !== 'idle') return 'deferred';
        await db
          .collection('actor_states')
          .deleteOne(/** @type {any} */ ({ _id: ownerKey, mode: 'idle' }), {
            session,
          });
        await roots.deleteOne(
          { _id: root._id, version: root.version, status: 'expired' },
          { session },
        );
        return;
      }
    } else if (root.status !== 'deleting') return;
    if (work.collection === rootCollection) {
      if (work.kind === 'guest') return;
      for (const [collection, filter] of childFilters(work.kind, root)) {
        if (
          await db
            .collection(collection)
            .findOne(filter, { session, projection: { _id: 1 } })
        )
          return 'deferred';
      }
      await roots.deleteOne(
        { _id: root._id, ownerKey, status: 'deleting', version: root.version },
        { session },
      );
      return;
    }
    await roots.updateOne(
      { _id: root._id, version: root.version },
      { $inc: { version: 1 } },
      { session },
    );
    const filter = {
      _id: work.id,
      ...(work.collection === 'operation_receipts'
        ? { actorKey: ownerKey }
        : { ownerKey }),
    };
    if (work.tag && tagDeadline) {
      await db.collection(work.collection).updateOne(
        {
          ...filter,
          $or: [
            { purgeAt: { $exists: false } },
            { purgeAt: null },
            { purgeAt: { $gt: tagDeadline } },
          ],
        },
        { $set: { purgeAt: tagDeadline } },
        { session },
      );
    } else if (work.kind === 'card' && work.collection === 'deck_entries') {
      const entry = await db
        .collection('deck_entries')
        .findOne(filter, { session, projection: { deckId: 1 } });
      await db.collection('deck_entries').deleteOne(filter, { session });
      if (entry?.deckId) {
        await db
          .collection('personal_decks')
          .updateOne(
            { _id: entry.deckId, ownerKey, status: 'active' },
            { $inc: { version: 1 }, $set: { updatedAt: at } },
            { session },
          );
      }
    } else {
      await db.collection(work.collection).deleteOne(filter, { session });
    }
  });
}
