import mongoose from 'mongoose';
import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';
import { AppError } from '../../middleware/http-error.js';
import {
  claimActorState,
  releaseActorState,
} from '../coordination/coordination-service.js';
import { toPartnerDto } from '../identity/dto.js';
import { assertPairCanEnterSession } from '../safety/safety-service.js';
import { reconcileCoordination } from '../maintenance/coordination-reconcile.js';
import { SELECTION_TIMEOUT_MS } from '../sessions/session-clock.js';
import { compareRank, rankCandidate } from './matching-criteria.js';

const { ObjectId } = mongoose.Types;
const deadline = () => new Date(Date.now() + 30000);
/** @param {string} code */
function conflict(code = 'VERSION_CONFLICT') {
  return new AppError({
    status: 409,
    code,
    message: 'Trạng thái ghép đã thay đổi.',
  });
}
/** @param {string} actorKey */
export async function reconcileMatching(actorKey) {
  const db = await connectDatabase();
  const state = await db
    .collection('actor_states')
    .findOne(/** @type {any} */ ({ _id: actorKey }));
  if (state?.mode === 'searching' && state.search.leaseUntil <= new Date())
    await reconcileCoordination(
      { collection: 'actor_states', id: actorKey },
      new Date(),
    );
  if (state?.mode === 'proposed')
    await reconcileCoordination(
      { collection: 'match_proposals', id: new ObjectId(state.resourceId) },
      new Date(),
    );
}
/** @param {any} db @param {string} actorKey @param {any} session */
export async function activeUser(db, actorKey, session) {
  const user = await db
    .collection('users')
    .findOne(
      { _id: new ObjectId(actorKey.slice(5)), status: 'active' },
      { session },
    );
  if (!user)
    throw new AppError({
      status: 403,
      code: 'ACCOUNT_LOCKED',
      message: 'Tài khoản không hoạt động.',
    });
  return user;
}
/** @param {string} actorKey @param {any} criteria @param {any} session */
export async function startSearch(actorKey, criteria, session) {
  const db = await connectDatabase();
  const user = await activeUser(db, actorKey, session);
  const partner = toPartnerDto(user);
  const search = {
    ...criteria,
    profileVersion: user.version ?? 0,
    partner,
    profileSnapshot: partner.profile,
    requestId: String(new ObjectId()),
    queuedAt: new Date(),
    leaseUntil: deadline(),
  };
  const state = await claimActorState({
    actorKey,
    mode: 'searching',
    search,
    session,
  });
  await matchCandidate(db, state, session);
}
/** @param {any} db @param {any} state @param {any} session */
async function matchCandidate(db, state, session) {
  const states = db.collection('actor_states');
  const candidates = [];
  for await (const candidate of states.find(
    {
      _id: { $ne: state._id },
      mode: 'searching',
      'search.leaseUntil': { $gt: new Date() },
    },
    { session },
  )) {
    if (!candidate.search?.partner) continue;
    const rank = rankCandidate(state.search, candidate.search);
    if (rank) candidates.push({ candidate, rank });
  }
  candidates.sort((a, b) => compareRank(a.rank, b.rank));
  for (const { candidate } of candidates) {
    if (candidate.search.leaseUntil <= new Date()) continue;
    const keys = [state._id, candidate._id];
    const blocked = await db.collection('blocks').findOne(
      {
        $or: [
          { blockerKey: keys[0], blockedKey: keys[1] },
          { blockerKey: keys[1], blockedKey: keys[0] },
        ],
      },
      { session },
    );
    if (blocked) continue;
    const current = await activeUser(db, state._id, session);
    if ((current.version ?? 0) !== state.search.profileVersion) return;
    const partner = await db
      .collection('users')
      .findOne(
        { _id: new ObjectId(candidate._id.slice(5)), status: 'active' },
        { session },
      );
    if (!partner || (partner.version ?? 0) !== candidate.search.profileVersion)
      continue;
    await assertPairCanEnterSession({
      db,
      session,
      firstActorKey: keys[0],
      secondActorKey: keys[1],
      expectedStates: Object.fromEntries(
        keys.map((key) => [key, { mode: 'searching' }]),
      ),
    });
    const id = new ObjectId();
    const now = new Date();
    for (const actor of [state, candidate]) {
      const result = await states.updateOne(
        {
          _id: actor._id,
          mode: 'searching',
          'search.requestId': actor.search.requestId,
          'search.leaseUntil': { $gt: now },
        },
        {
          $set: { mode: 'proposed', resourceId: String(id), updatedAt: now },
          $unset: { search: '' },
          $inc: { version: 1 },
        },
        { session },
      );
      if (!result.modifiedCount) throw conflict();
    }
    await db.collection('match_proposals').insertOne(
      {
        _id: id,
        status: 'pending',
        version: 0,
        participants: [state, candidate].map((actor) => ({
          actorKey: actor._id,
          searchRequestId: actor.search.requestId,
          criteriaSnapshot: actor.search,
        })),
        suggestedMinutes: Math.min(
          state.search.desiredMinutes,
          candidate.search.desiredMinutes,
        ),
        createdAt: now,
        updatedAt: now,
        expiresAt: deadline(),
      },
      { session },
    );
    return;
  }
}
/** @param {string} actorKey @param {string} id */
export async function heartbeat(actorKey, id) {
  const db = await connectDatabase();
  return withTransaction(async (session) => {
    const now = new Date(),
      leaseUntil = deadline();
    const state = await db.collection('actor_states').findOneAndUpdate(
      /** @type {any} */ ({
        _id: actorKey,
        mode: 'searching',
        'search.requestId': id,
        'search.leaseUntil': { $gt: now },
      }),
      { $set: { 'search.leaseUntil': leaseUntil, updatedAt: now } },
      { session, returnDocument: 'after' },
    );
    if (!state)
      throw new AppError({
        status: 404,
        code: 'RESOURCE_NOT_FOUND',
        message: 'Không tìm thấy lượt tìm.',
      });
    const user = await activeUser(db, actorKey, session);
    if ((user.version ?? 0) !== state.search.profileVersion) throw conflict();
    await matchCandidate(db, state, session);
    return { leaseUntil };
  });
}
/** @param {string} actorKey @param {string} id @param {number} version @param {any} session */
export async function cancelSearch(actorKey, id, version, session) {
  const db = await connectDatabase();
  if (
    !(await db.collection('actor_states').findOne(
      /** @type {any} */ ({
        _id: actorKey,
        mode: 'searching',
        'search.requestId': id,
      }),
      { session },
    ))
  )
    throw new AppError({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: 'Không tìm thấy lượt tìm.',
    });
  await releaseActorState({
    actorKey,
    expectedVersion: version,
    mode: 'searching',
    searchRequestId: id,
    session,
  });
}
/** @param {string} key @param {string} id @param {any} [session] */
export async function loadProposal(key, id, session) {
  const db = await connectDatabase();
  const p = await db
    .collection('match_proposals')
    .findOne(
      { _id: new ObjectId(id), 'participants.actorKey': key },
      { session },
    );
  if (!p)
    throw new AppError({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
      message: 'Không tìm thấy đề nghị.',
    });
  return p;
}
/** @param {any} p @param {string} key */
export function proposalDto(p, key) {
  const me = p.participants.find(
    /** @param {any} x */ (x) => x.actorKey === key,
  );
  const other = p.participants.find(
    /** @param {any} x */ (x) => x.actorKey !== key,
  );
  const a = me.criteriaSnapshot,
    b = other.criteriaSnapshot;
  return {
    id: String(p._id),
    status: p.status,
    version: p.version,
    expiresAt: p.expiresAt,
    acceptedByMe: Boolean(me.acceptedAt),
    acceptedByPartner: Boolean(other.acceptedAt),
    partner: b.partner,
    commonCriteria: {
      sameLevel: a.level === b.level,
      interests: (a.profileSnapshot.interests ?? []).filter(
        /** @param {string} x */ (x) =>
          b.profileSnapshot.interests?.includes(x),
      ),
    },
    suggestedMinutes: p.suggestedMinutes,
    ...(p.practiceSessionId ? { sessionId: String(p.practiceSessionId) } : {}),
  };
}
/** @param {string} key @param {string} id @param {number} version @param {string} decision @param {any} session */
export async function changeProposal(key, id, version, decision, session) {
  const db = await connectDatabase(),
    p = await loadProposal(key, id, session);
  if (
    p.status === 'expired' ||
    (p.status === 'pending' && p.expiresAt <= new Date())
  )
    throw conflict('PROPOSAL_EXPIRED');
  if (p.status !== 'pending' || p.version !== version) throw conflict();
  const me = p.participants.find(
    /** @param {any} x */ (x) => x.actorKey === key,
  );
  if (decision === 'accept') {
    if (me.acceptedAt) return;
    me.acceptedAt = new Date();
    if (p.participants.every(/** @param {any} x */ (x) => x.acceptedAt)) {
      const keys = p.participants.map(/** @param {any} x */ (x) => x.actorKey);
      await assertPairCanEnterSession({
        db,
        session,
        firstActorKey: keys[0],
        secondActorKey: keys[1],
        expectedStates: Object.fromEntries(
          keys.map(
            /** @param {string} k */ (k) => [
              k,
              { mode: 'proposed', resourceId: id },
            ],
          ),
        ),
      });
      const now = new Date(),
        sid = new ObjectId();
      await db.collection('practice_sessions').insertOne(
        {
          _id: sid,
          originKind: 'match',
          originId: p._id,
          members: keys.map(
            /** @param {string} actorKey */ (actorKey) => ({
              actorKey,
              kind: 'user',
              userId: new ObjectId(actorKey.slice(5)),
            }),
          ),
          status: 'preparing',
          version: 0,
          roomName: 'session-' + sid,
          presence: keys.map(
            /** @param {string} actorKey */ (actorKey) => ({
              actorKey,
              connected: false,
              reconnectUntil: new Date(now.getTime() + 300000),
            }),
          ),
          suggestedMinutes: p.suggestedMinutes,
          activeDurationMs: 0,
          selectionRemainingMs: SELECTION_TIMEOUT_MS,
          screenShare: { state: 'idle', version: 0 },
          mediaCleanup: { state: 'none', attempts: 0 },
          createdAt: now,
          updatedAt: now,
        },
        { session },
      );
      p.practiceSessionId = sid;
      p.status = 'accepted';
    }
  } else p.status = decision === 'reject' ? 'rejected' : 'cancelled';
  if (p.status !== 'pending') {
    const update = p.practiceSessionId
      ? {
          $set: {
            mode: 'inSession',
            resourceId: String(p.practiceSessionId),
            updatedAt: new Date(),
          },
        }
      : {
          $set: { mode: 'idle', updatedAt: new Date() },
          $unset: { resourceId: '' },
        };
    const result = await db.collection('actor_states').updateMany(
      {
        _id: {
          $in: p.participants.map(/** @param {any} x */ (x) => x.actorKey),
        },
        mode: 'proposed',
        resourceId: id,
      },
      { ...update, $inc: { version: 1 } },
      { session },
    );
    if (result.modifiedCount !== 2) throw conflict();
  }
  const result = await db.collection('match_proposals').updateOne(
    {
      _id: p._id,
      version,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        participants: p.participants,
        status: p.status,
        updatedAt: new Date(),
        ...(p.practiceSessionId
          ? { practiceSessionId: p.practiceSessionId }
          : {}),
      },
      $inc: { version: 1 },
    },
    { session },
  );
  if (!result.modifiedCount) throw conflict('PROPOSAL_EXPIRED');
}
