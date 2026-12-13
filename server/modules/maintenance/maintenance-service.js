import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';
import { reconcileMediaPresence } from '../sessions/session-reconcile-service.js';
import { reconcileSessionDeadline } from '../sessions/session-lifecycle-service.js';
import { CONNECTION_TIMEOUT_MS } from '../sessions/session-clock.js';
import { cleanupSessionMedia } from '../sessions/media-cleanup-service.js';
import { reconcileScreenShare } from '../sessions/screen-share-service.js';
import {
  coordinationWork,
  reconcileCoordination,
} from './coordination-reconcile.js';
import {
  learningCleanupWork,
  applyLearningCleanup,
} from './learning-cleanup.js';

const BATCH_LIMIT = 100;

/** @param {Date} at */
async function* sessionWork(at) {
  const db = await connectDatabase();
  const presenceCooldownCutoff = new Date(at.getTime() - 6_000);
  const connectionDeadlineCutoff = new Date(
    at.getTime() - CONNECTION_TIMEOUT_MS,
  );
  const cursor = db.collection('practice_sessions').aggregate([
    {
      $match: {
        $or: [
          {
            status: { $in: ['preparing', 'active', 'reconnecting'] },
            $or: [
              { presenceUnverified: true },
              { presenceCheck: { $exists: true } },
              { 'screenShare.state': { $in: ['granting', 'revoking'] } },
              {
                'screenShare.state': 'active',
                'screenShare.publishGraceUntil': { $lte: at },
              },
              { 'screenShare.permissionLeaseUntil': { $exists: true } },
              { presenceCheckedAt: { $exists: false } },
              { presenceCheckedAt: { $lte: presenceCooldownCutoff } },
              {
                startedAt: { $exists: false },
                createdAt: { $lte: connectionDeadlineCutoff },
              },
              {
                presence: {
                  $elemMatch: {
                    connected: false,
                    reconnectUntil: { $lte: at },
                  },
                },
              },
              {
                $expr: {
                  $and: [
                    { $not: '$deckVersionId' },
                    { $eq: [{ $type: '$selectionRunningSince' }, 'date'] },
                    {
                      $lte: [
                        {
                          $add: [
                            '$selectionRunningSince',
                            '$selectionRemainingMs',
                          ],
                        },
                        at,
                      ],
                    },
                  ],
                },
              },
              {
                $expr: {
                  $and: [
                    '$deckVersionId',
                    { $eq: [{ $type: '$firstDrawRunningSince' }, 'date'] },
                    {
                      $lte: [
                        {
                          $add: [
                            '$firstDrawRunningSince',
                            '$firstDrawRemainingMs',
                          ],
                        },
                        at,
                      ],
                    },
                  ],
                },
              },
            ],
          },
          { status: 'ended', 'mediaCleanup.state': 'pending' },
        ],
      },
    },
    {
      $set: {
        maintenanceAttemptAt: {
          $cond: [
            { $eq: ['$status', 'ended'] },
            '$mediaCleanup.lastAttemptAt',
            '$presenceCheckedAt',
          ],
        },
      },
    },
    { $sort: { maintenanceAttemptAt: 1, _id: 1 } },
  ]);
  try {
    for await (const doc of cursor) yield doc._id;
  } finally {
    await cursor.close();
  }
}

/** @param {Date} at */
async function* retentionWork(at) {
  const db = await connectDatabase();
  for (const collection of [
    'auth_sessions',
    'password_reset_tokens',
    'rate_limits',
    'operation_receipts',
    'webhook_receipts',
  ]) {
    const filter = {
      purgeAt: { $lte: at },
      ...(['auth_sessions', 'password_reset_tokens'].includes(collection) && {
        expiresAt: { $lte: at },
      }),
    };
    const cursor = db
      .collection(collection)
      .find(filter, { projection: { _id: 1 } })
      .sort({ _id: 1 });
    try {
      for await (const doc of cursor) yield { collection, id: doc._id, filter };
    } finally {
      await cursor.close();
    }
  }
}

/** @param {any} id @param {Date} at */
async function reconcilePracticeSession(id, at) {
  const db = await connectDatabase();
  let doc = await db.collection('practice_sessions').findOne({ _id: id });
  if (!doc) return;
  if (doc.status !== 'ended') {
    // Resolve an abandoned presence lease and query real media before trusting clocks.
    await reconcileMediaPresence(doc, () => at);
    doc = await withTransaction(async (session) => {
      const current = await db
        .collection('practice_sessions')
        .findOne({ _id: id }, { session });
      return current ? reconcileSessionDeadline(current, at, session) : null;
    });
  }
  if (!doc) return;
  if (doc.status === 'ended') return cleanupSessionMedia(id);
  else await reconcileScreenShare(doc, () => at);
}

/**
 * One shared budget for coordination roots, session roots and individual learning
 * documents. Related CAS guards/reservation releases are part of the same resource.
 * No collection-wide writes or unbounded deletion cascades.
 * @param {{now?: () => Date}} [options]
 */
export async function reconcileMaintenance({ now = () => new Date() } = {}) {
  const at = now();
  const iterators = [
    coordinationWork(at),
    sessionWork(at),
    learningCleanupWork(at),
    retentionWork(at),
  ];
  const handlers = [
    (/** @type {any} */ value) => reconcileCoordination(value, at),
    (/** @type {any} */ value) => reconcilePracticeSession(value, at),
    (/** @type {any} */ value) => applyLearningCleanup(value, at),
    async (/** @type {any} */ value) => {
      const db = await connectDatabase();
      await db
        .collection(value.collection)
        .deleteOne({ _id: value.id, ...value.filter });
    },
  ];
  let attempted = 0;
  let processed = 0;
  let errors = 0;
  const done = new Set();
  try {
    while (attempted < BATCH_LIMIT && done.size < iterators.length) {
      for (
        let index = 0;
        index < iterators.length && attempted < BATCH_LIMIT;
        index++
      ) {
        if (done.has(index)) continue;
        const item = await iterators[index].next();
        if (item.done) {
          done.add(index);
          continue;
        }
        attempted++;
        try {
          const result = await handlers[index](item.value);
          if (result === false) errors++;
          else if (result !== 'deferred') processed++;
        } catch {
          errors++;
          const resource = /** @type {any} */ (item.value);
          console.warn(
            JSON.stringify({
              code: 'MAINTENANCE_RESOURCE_FAILED',
              group: index,
              collection: resource.collection ?? 'practice_sessions',
              resourceId: String(resource.id ?? resource),
            }),
          );
        }
      }
    }
  } finally {
    for (const iterator of iterators) await iterator.return(undefined);
  }
  // Re-enumerate against committed state: failed/unfinished work remains visible.
  let remaining = 0;
  for (const iterator of [
    coordinationWork(at),
    sessionWork(at),
    learningCleanupWork(at),
    retentionWork(at),
  ]) {
    try {
      while (!(await iterator.next()).done) remaining++;
    } finally {
      await iterator.return(undefined);
    }
  }
  console.info(
    JSON.stringify({
      code: 'MAINTENANCE_RECONCILED',
      processed,
      remaining,
      errors,
    }),
  );
  return { processed, remaining };
}
