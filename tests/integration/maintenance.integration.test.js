import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import request from 'supertest';
import {
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  describe,
  it,
  expect,
  vi,
} from 'vitest';
import { createApp } from '../../server/app.js';
import {
  connectDatabase,
  disconnectDatabase,
  withTransaction,
} from '../../server/persistence/database.js';
import { reconcileMaintenance } from '../../server/modules/maintenance/maintenance-service.js';
import {
  GUEST_COLLECTIONS,
  applyLearningCleanup,
} from '../../server/modules/maintenance/learning-cleanup.js';
import { up } from '../../server/persistence/migrations/20261103000100-add-design-indexes.js';
import { hashGuestCredential } from '../../server/modules/identity/crypto.js';
import { guestAccess } from '../../server/modules/learning/guest-write-guard.js';
import {
  preparingSession,
  SESSION_ID,
  SESSION_ACTORS,
} from '../fixtures/session-fixtures.js';
import {
  listMediaParticipants,
  removeMediaParticipant,
  closeMediaRoom,
} from '../../server/integrations/livekit/room-service.js';

vi.mock('../../server/integrations/livekit/room-service.js', () => ({
  listMediaParticipants: vi.fn(async () => []),
  removeMediaParticipant: vi.fn(async () => {}),
  closeMediaRoom: vi.fn(async () => {}),
  notifyMediaSession: vi.fn(async () => {}),
  hasScreenMedia: vi.fn(() => false),
  setScreenPermission: vi.fn(),
}));
const { ObjectId } = mongoose.Types;
const at = new Date('2026-11-29T12:00:00Z');
const deadline = new Date(at.getTime() - 1000);
const credential = 'guest-maintenance-fixture-credential';
const guestId = new ObjectId('807f1f77bcf86cd799439011');
const ownerKey = `guest:${guestId}`;
const userKey = SESSION_ACTORS[0];
/** @type {MongoMemoryReplSet} */ let replica;
/** @type {import('mongoose').mongo.Db} */ let db;
const app = createApp();
const run = () => reconcileMaintenance({ now: () => new Date(at) });

/** @param {{expiresAt?: Date, status?: string}} [overrides] */
async function seedGuest(overrides = {}) {
  const expiresAt = overrides.expiresAt ?? deadline;
  await db.collection('guest_sessions').insertOne({
    _id: guestId,
    credentialHash: hashGuestCredential(credential),
    practiceSessionId: SESSION_ID,
    status: 'summary',
    version: 0,
    cleanupState: 'pending',
    expiresAt,
    ...overrides,
  });
  await db
    .collection('actor_states')
    .insertOne(
      /** @type {any} */ ({ _id: ownerKey, mode: 'idle', version: 0 }),
    );
  await db.collection('practice_sessions').insertOne({
    ...preparingSession(new Date(expiresAt.getTime() - 1200_000)),
    status: 'ended',
    endedAt: new Date(expiresAt.getTime() - 900_000),
    deckVersionId: new ObjectId(),
    members: [
      { actorKey: userKey, kind: 'user' },
      { actorKey: ownerKey, kind: 'guest' },
    ],
  });
  for (const collection of GUEST_COLLECTIONS) {
    await db.collection(collection).insertOne(
      collection === 'operation_receipts'
        ? {
            actorKey: ownerKey,
            action: 'POST',
            resourceKey: '/fixture',
            operationId: 'guest-receipt',
          }
        : {
            ownerKey,
            deckId: new ObjectId(),
            cardKey: `knowledge:${new ObjectId()}`,
            marker: 'private',
          },
    );
    await db.collection(collection).insertOne(
      collection === 'operation_receipts'
        ? {
            actorKey: userKey,
            action: 'POST',
            resourceKey: '/fixture',
            operationId: 'user-receipt',
          }
        : {
            ownerKey: userKey,
            deckId: new ObjectId(),
            cardKey: `knowledge:${new ObjectId()}`,
            marker: 'account',
          },
    );
  }
}

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: '8.2.7' },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ args: ['--setParameter', 'ttlMonitorEnabled=false'] }],
  });
  vi.stubEnv('MONGODB_URI', replica.getUri());
  vi.stubEnv('MONGODB_DB_NAME', 'chiikaiwa_maintenance_test');
  vi.stubEnv('APP_ORIGIN', 'http://127.0.0.1:5173');
  db = await connectDatabase();
  await up(db);
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
  vi.clearAllMocks();
  vi.mocked(listMediaParticipants).mockResolvedValue([]);
  vi.mocked(removeMediaParticipant).mockResolvedValue(undefined);
  vi.mocked(closeMediaRoom).mockResolvedValue(undefined);
  for (const collection of await db.listCollections().toArray())
    await db.collection(collection.name).deleteMany({});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await disconnectDatabase();
  await replica?.stop();
  vi.unstubAllEnvs();
});

describe('BE-033 MongoDB maintenance', () => {
  it('counts failed media cleanup as an error and retries successfully', async () => {
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(at),
      status: 'ended',
      endedAt: at,
      mediaCleanup: { state: 'pending' },
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.mocked(closeMediaRoom).mockRejectedValueOnce(new Error('offline'));
    expect(await run()).toEqual({ processed: 0, remaining: 1 });
    expect(info).toHaveBeenLastCalledWith(
      expect.stringContaining('"errors":1'),
    );
    expect(await run()).toEqual({ processed: 1, remaining: 0 });
  });

  it('reaches the 101st room on the second run despite 100 persistent failures', async () => {
    const ids = Array.from({ length: 101 }, () => new ObjectId());
    await db.collection('practice_sessions').insertMany(
      ids.map((id, index) => ({
        ...preparingSession(at),
        _id: id,
        roomName: `retry-room-${index}`,
        status: 'ended',
        endedAt: at,
        presenceCheckedAt: at,
        mediaCleanup: { state: 'pending' },
      })),
    );
    vi.mocked(closeMediaRoom).mockImplementation(async (room) => {
      if (room !== 'retry-room-100') throw new Error('offline');
    });
    expect(await run()).toEqual({ processed: 0, remaining: 101 });
    expect(closeMediaRoom).not.toHaveBeenCalledWith('retry-room-100');
    expect(await run()).toEqual({ processed: 1, remaining: 100 });
    expect(
      await db.collection('practice_sessions').findOne({ _id: ids[100] }),
    ).toMatchObject({ mediaCleanup: { state: 'complete' } });
  });

  it('runs actual cleanup through authenticated POST and repeated cron HTTP requests', async () => {
    await seedGuest();
    vi.stubEnv('MAINTENANCE_SECRET', 'maintenance-integration-secret-123456');
    vi.stubEnv('CRON_SECRET', 'cron-integration-secret-123456789012');
    const first = await request(app)
      .post('/api/v1/maintenance/reconcile')
      .set('Authorization', 'Bearer maintenance-integration-secret-123456');
    expect(first.status).toBe(200);
    expect(first.body.data.remaining).toBe(0);
    expect(first.body.data.processed).toBeGreaterThan(0);
    for (let index = 0; index < 2; index++) {
      const result = await request(app)
        .get('/api/v1/maintenance/cron')
        .set('Authorization', 'Bearer cron-integration-secret-123456789012');
      expect(result.status).toBe(200);
      expect(result.body.data).toEqual({ processed: 0, remaining: 0 });
    }
  });

  it('cleans an abandoned waiting guest after a used invitation and preserves a valid waiting guest', async () => {
    const invitationId = new ObjectId();
    const requestId = new ObjectId();
    await db.collection('invitations').insertOne({
      _id: invitationId,
      code: 'waiting-fixture',
      hostKey: userKey,
      status: 'open',
      expiresAt: new Date(at.getTime() + 60_000),
      version: 0,
    });
    await db.collection('invite_requests').insertOne({
      _id: requestId,
      invitationId,
      requesterKey: ownerKey,
      status: 'pending',
      expiresAt: new Date(at.getTime() + 60_000),
      version: 0,
    });
    await db.collection('guest_sessions').insertOne({
      _id: guestId,
      invitationId,
      status: 'waiting',
      version: 0,
      credentialHash: hashGuestCredential(credential),
      cleanupState: 'pending',
    });
    await db.collection('actor_states').insertOne(
      /** @type {any} */ ({
        _id: ownerKey,
        mode: 'requestingInvite',
        resourceId: String(requestId),
        version: 0,
      }),
    );
    expect(await run()).toEqual({ processed: 0, remaining: 0 });
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).not.toBeNull();
    await db
      .collection('invitations')
      .updateOne({ _id: invitationId }, { $set: { status: 'used' } });
    expect((await run()).remaining).toBe(0);
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).toBeNull();
    expect(
      await db.collection('invite_requests').findOne({ _id: requestId }),
    ).toMatchObject({ status: 'expired' });
    expect(
      await db
        .collection('actor_states')
        .findOne(/** @type {any} */ ({ _id: ownerKey })),
    ).toBeNull();
  });

  it('recovers a missing guest deadline from the logical session end', async () => {
    await seedGuest();
    await db
      .collection('guest_sessions')
      .updateOne(
        { _id: guestId },
        { $set: { status: 'active' }, $unset: { expiresAt: '' } },
      );
    expect((await run()).remaining).toBe(0);
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).toBeNull();
    expect(
      await db.collection('session_personal').countDocuments({ ownerKey }),
    ).toBe(0);
    expect(
      await db
        .collection('session_personal')
        .countDocuments({ ownerKey: userKey }),
    ).toBe(1);
  });

  it('DB-T14/15 and AV-07: denies stale cookie before cleanup and retains account/shared history', async () => {
    await seedGuest();
    // Identity deadline is evaluated against real server time; the fixture is already expired.
    const before = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `ck_guest=${credential}`);
    expect(before.status).toBe(410);
    const shared = await db
      .collection('practice_sessions')
      .findOne({ _id: SESSION_ID });
    const card = {
      sessionId: SESSION_ID,
      slot: 1,
      scenarioVersionId: new ObjectId(),
      marker: 'shared-card',
    };
    await db.collection('session_cards').insertOne(card);
    await db.collection('reports').insertOne({
      reporterKey: userKey,
      reportedKey: ownerKey,
      sessionId: SESSION_ID,
      status: 'new',
    });
    await db.collection('statistics').insertOne(
      /** @type {any} */ ({
        _id: 'lifetime',
        reviewCount: 25,
        submittedQuizCount: 7,
      }),
    );
    const result = await run();
    expect(result.remaining).toBe(0);
    expect(result.processed).toBeLessThanOrEqual(100);
    for (const collection of GUEST_COLLECTIONS) {
      expect(
        await db
          .collection(collection)
          .countDocuments(
            collection === 'operation_receipts'
              ? { actorKey: ownerKey }
              : { ownerKey },
          ),
      ).toBe(0);
      expect(
        await db
          .collection(collection)
          .countDocuments(
            collection === 'operation_receipts'
              ? { actorKey: userKey }
              : { ownerKey: userKey },
          ),
      ).toBe(1);
    }
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).toBeNull();
    expect(
      await db
        .collection('actor_states')
        .findOne(/** @type {any} */ ({ _id: ownerKey })),
    ).toBeNull();
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toEqual(shared);
    expect(
      await db
        .collection('session_cards')
        .countDocuments({ sessionId: SESSION_ID }),
    ).toBe(1);
    expect(
      await db.collection('reports').countDocuments({ reportedKey: ownerKey }),
    ).toBe(1);
    expect(
      await db
        .collection('statistics')
        .findOne(/** @type {any} */ ({ _id: 'lifetime' })),
    ).toMatchObject({ reviewCount: 25, submittedQuizCount: 7 });
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Cookie', `ck_guest=${credential}`)
      ).status,
    ).toBe(401);
    expect(await run()).toEqual({ processed: 0, remaining: 0 });
  });

  it('assigns the original deadline before expiry, including receipts, without extending shorter retention', async () => {
    const expiresAt = new Date(at.getTime() + 60_000);
    await seedGuest({ expiresAt });
    const short = new Date(at.getTime() + 10_000);
    await db
      .collection('saved_items')
      .updateOne({ ownerKey }, { $set: { purgeAt: short } });
    expect((await run()).remaining).toBe(0);
    for (const collection of GUEST_COLLECTIONS) {
      const doc = await db
        .collection(collection)
        .findOne(
          collection === 'operation_receipts'
            ? { actorKey: ownerKey }
            : { ownerKey },
        );
      expect(doc?.purgeAt).toEqual(
        collection === 'saved_items' ? short : expiresAt,
      );
      expect(
        await db
          .collection(collection)
          .findOne(
            collection === 'operation_receipts'
              ? { actorKey: userKey }
              : { ownerKey: userKey },
          ),
      ).not.toHaveProperty('purgeAt');
    }
    expect(await run()).toEqual({ processed: 0, remaining: 0 });
  });

  it('caps a large guest at 100 individual cleanup steps, keeps the root until children are gone, and resumes', async () => {
    await seedGuest();
    await db.collection('session_personal').deleteMany({ ownerKey });
    await db.collection('session_personal').insertMany(
      Array.from({ length: 140 }, () => ({
        ownerKey,
        sessionId: new ObjectId(),
      })),
    );
    const first = await run();
    expect(first.processed).toBe(100);
    expect(first.remaining).toBeGreaterThan(0);
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).not.toBeNull();
    expect(
      await db.collection('session_personal').countDocuments({ ownerKey }),
    ).toBeGreaterThan(0);
    expect((await run()).remaining).toBe(0);
    expect(await run()).toEqual({ processed: 0, remaining: 0 });
  });

  it('DB-T15: rolls back a failing child deletion and its parent guard, then resumes after failure', async () => {
    await seedGuest({ status: 'expired' });
    const original = mongoose.mongo.Collection.prototype.deleteOne;
    const spy = vi
      .spyOn(mongoose.mongo.Collection.prototype, 'deleteOne')
      .mockImplementation(
        /** @this {import('mongoose').mongo.Collection} */ async function (
          filter,
          options,
        ) {
          if (this.collectionName === 'saved_sources')
            throw new Error('injected cleanup failure');
          return original.call(this, filter, options);
        },
      );
    const source = await db.collection('saved_sources').findOne({ ownerKey });
    const rootBefore = await db
      .collection('guest_sessions')
      .findOne({ _id: guestId });
    await expect(
      applyLearningCleanup(
        {
          kind: 'guest',
          root: guestId,
          collection: 'saved_sources',
          id: source?._id,
          expired: true,
        },
        at,
      ),
    ).rejects.toThrow('injected cleanup failure');
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).toEqual(rootBefore);
    const first = await run();
    expect(first.remaining).toBeGreaterThan(0);
    expect(
      await db.collection('saved_sources').countDocuments({ ownerKey }),
    ).toBe(1);
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).not.toBeNull();
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Cookie', `ck_guest=${credential}`)
      ).status,
    ).toBe(410);
    spy.mockRestore();
    expect((await run()).remaining).toBe(0);
  });

  it('serializes concurrent cron runs and never resurrects an expired guest write', async () => {
    await seedGuest({ status: 'expired' });
    await expect(
      withTransaction((session) =>
        guestAccess(
          db,
          { kind: 'guest', actorKey: ownerKey, guestId },
          session,
          true,
        ),
      ),
    ).rejects.toMatchObject({ code: 'GUEST_EXPIRED' });
    await Promise.all([run(), run()]);
    expect((await run()).remaining).toBe(0);
    expect(
      await db.collection('session_personal').countDocuments({ ownerKey }),
    ).toBe(0);
    expect(
      await db
        .collection('session_personal')
        .countDocuments({ ownerKey: userKey }),
    ).toBe(1);
  });

  it('DB-T12/17: deletes deck entries only; removes manual card dependents and receipts, retaining counters', async () => {
    const counters = {
      _id: 'lifetime',
      registeredAccounts: 4,
      startedSessions: 2,
      reviewCount: 23,
      submittedQuizCount: 3,
      updatedAt: at,
    };
    await db.collection('statistics').insertOne(/** @type {any} */ (counters));
    const deckId = new ObjectId();
    const activeDeckId = new ObjectId();
    const manualId = new ObjectId();
    const keptId = new ObjectId();
    const cardKey = `manual:${manualId}`;
    await db.collection('personal_decks').insertMany([
      {
        _id: deckId,
        ownerKey: userKey,
        status: 'deleting',
        version: 1,
      },
      {
        _id: activeDeckId,
        ownerKey: userKey,
        status: 'active',
        version: 2,
      },
    ]);
    await db.collection('manual_cards').insertMany([
      { _id: manualId, ownerKey: userKey, status: 'deleting', version: 1 },
      { _id: keptId, ownerKey: userKey, status: 'active', version: 1 },
    ]);
    await db.collection('deck_entries').insertMany([
      { ownerKey: userKey, deckId, cardKey: `manual:${keptId}` },
      { ownerKey: userKey, deckId: activeDeckId, cardKey },
    ]);
    for (const collection of ['card_progress', 'review_logs'])
      await db.collection(collection).insertMany([
        { ownerKey: userKey, cardKey, operationId: 'delete-review' },
        {
          ownerKey: userKey,
          cardKey: `manual:${keptId}`,
          operationId: 'keep-review',
        },
      ]);
    await db.collection('operation_receipts').insertMany([
      {
        actorKey: userKey,
        action: 'DELETE',
        resourceKey: `/api/v1/me/manual-cards/${manualId}`,
        operationId: 'delete-card',
        resultRef: String(manualId),
      },
      {
        actorKey: userKey,
        action: 'PUT',
        resourceKey: `/api/v1/me/decks/${activeDeckId}/cards/${encodeURIComponent(cardKey)}`,
        operationId: 'add-deck-card',
        resultRef: String(activeDeckId),
      },
    ]);
    expect((await run()).remaining).toBe(0);
    expect(
      await db.collection('manual_cards').findOne({ _id: manualId }),
    ).toBeNull();
    expect(
      await db.collection('manual_cards').findOne({ _id: keptId }),
    ).not.toBeNull();
    expect(
      await db.collection('personal_decks').findOne({ _id: deckId }),
    ).toBeNull();
    expect(
      await db.collection('personal_decks').findOne({ _id: activeDeckId }),
    ).toMatchObject({ status: 'active', version: 3 });
    expect(await db.collection('deck_entries').countDocuments({})).toBe(0);
    expect(
      await db
        .collection('card_progress')
        .countDocuments({ cardKey: `manual:${keptId}` }),
    ).toBe(1);
    expect(await db.collection('review_logs').countDocuments({ cardKey })).toBe(
      0,
    );
    expect(
      await db
        .collection('operation_receipts')
        .countDocuments({ actorKey: userKey }),
    ).toBe(0);
    expect(
      await db
        .collection('statistics')
        .findOne(/** @type {any} */ ({ _id: 'lifetime' })),
    ).toEqual(counters);
  });

  it('rechecks the deleting guard rather than deleting a live card from stale work', async () => {
    const id = new ObjectId();
    await db
      .collection('manual_cards')
      .insertOne({ _id: id, ownerKey: userKey, status: 'active', version: 1 });
    const child = await db
      .collection('card_progress')
      .insertOne({ ownerKey: userKey, cardKey: `manual:${id}` });
    await applyLearningCleanup(
      {
        kind: 'card',
        root: id,
        collection: 'card_progress',
        id: child.insertedId,
      },
      at,
    );
    expect(await db.collection('card_progress').countDocuments({})).toBe(1);
  });

  it('expires lease, proposal and invitation without releasing a newer reservation', async () => {
    const proposalId = new ObjectId();
    const invitationId = new ObjectId();
    const requestId = new ObjectId();
    await db.collection('actor_states').insertMany(
      /** @type {any} */ ([
        {
          _id: 'user:search',
          mode: 'searching',
          version: 0,
          search: { requestId: 'lease', leaseUntil: deadline },
        },
        {
          _id: 'user:p1',
          mode: 'proposed',
          resourceId: String(proposalId),
          version: 0,
        },
        {
          _id: 'user:p2',
          mode: 'inSession',
          resourceId: String(new ObjectId()),
          version: 5,
        },
        {
          _id: 'user:host',
          mode: 'inviting',
          resourceId: String(invitationId),
          version: 0,
        },
        {
          _id: 'user:requester',
          mode: 'requestingInvite',
          resourceId: String(requestId),
          version: 0,
        },
      ]),
    );
    await db.collection('match_proposals').insertOne({
      _id: proposalId,
      status: 'pending',
      version: 0,
      expiresAt: deadline,
      participants: [{ actorKey: 'user:p1' }, { actorKey: 'user:p2' }],
    });
    await db.collection('invitations').insertOne({
      _id: invitationId,
      hostKey: 'user:host',
      code: 'fixture',
      status: 'open',
      version: 0,
      expiresAt: deadline,
    });
    await db.collection('invite_requests').insertOne({
      _id: requestId,
      invitationId,
      requesterKey: 'user:requester',
      status: 'pending',
      version: 0,
      expiresAt: deadline,
    });
    // Give the newer reservation a live resource so dangling-state repair does not release it.
    const p2 = await db
      .collection('actor_states')
      .findOne(/** @type {any} */ ({ _id: 'user:p2' }));
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(at),
      _id: new ObjectId(p2?.resourceId),
      presenceCheckedAt: at,
    });
    expect((await run()).remaining).toBe(0);
    for (const key of ['user:search', 'user:p1', 'user:host', 'user:requester'])
      expect(
        await db
          .collection('actor_states')
          .findOne(/** @type {any} */ ({ _id: key })),
      ).toMatchObject({ mode: 'idle' });
    expect(
      await db
        .collection('actor_states')
        .findOne(/** @type {any} */ ({ _id: 'user:p2' })),
    ).toMatchObject({ mode: 'inSession', version: 5 });
  });

  it('processes at most 100 expired requests from one invitation per run', async () => {
    const invitationId = new ObjectId();
    await db.collection('invitations').insertOne({
      _id: invitationId,
      code: 'used',
      status: 'used',
      expiresAt: deadline,
    });
    await db.collection('invite_requests').insertMany(
      Array.from({ length: 130 }, (_, index) => ({
        invitationId,
        requesterKey: `user:${index}`,
        status: 'pending',
        version: 0,
        expiresAt: deadline,
      })),
    );
    const result = await run();
    expect(result).toEqual({ processed: 100, remaining: 30 });
    expect((await run()).remaining).toBe(0);
  });

  it('reconciles the logical session deadline and retries failed media cleanup without extending guest grace', async () => {
    const createdAt = new Date(at.getTime() - 1200_000);
    const doc = preparingSession(createdAt);
    await db.collection('practice_sessions').insertOne(doc);
    vi.mocked(removeMediaParticipant).mockRejectedValue(
      new Error('media unavailable'),
    );
    expect((await run()).remaining).toBeGreaterThan(0);
    const ended = await db
      .collection('practice_sessions')
      .findOne({ _id: SESSION_ID });
    expect(ended).toMatchObject({
      status: 'ended',
      endedAt: new Date(createdAt.getTime() + 300_000),
      activeDurationMs: 0,
    });
    expect(ended?.mediaCleanup.state).toBe('pending');
    vi.mocked(removeMediaParticipant).mockResolvedValue(undefined);
    expect((await run()).remaining).toBe(0);
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toMatchObject({
      endedAt: ended?.endedAt,
      mediaCleanup: { state: 'complete' },
    });
  });

  it('distrusts stale active presence and does not count offline time as practice', async () => {
    const startedAt = new Date(at.getTime() - 3600_000);
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(startedAt),
      status: 'active',
      startedAt,
      activeSince: startedAt,
      deckVersionId: new ObjectId(),
      lastBothPresentAt: startedAt,
      presence: SESSION_ACTORS.map((actorKey) => ({
        actorKey,
        connected: true,
        connectionSid: actorKey,
      })),
    });
    await run();
    expect(listMediaParticipants).toHaveBeenCalledOnce();
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toMatchObject({ status: 'reconnecting', activeDurationMs: 0 });
  });

  it('keeps an unresolved screen-share revocation visible in remaining even with a fresh presence snapshot', async () => {
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(at),
      status: 'active',
      startedAt: at,
      deckVersionId: new ObjectId(),
      presenceCheckedAt: at,
      screenShare: {
        state: 'revoking',
        ownerKey: userKey,
        version: 1,
        permissionLeaseUntil: new Date(at.getTime() + 20_000),
      },
    });
    expect(await run()).toEqual({ processed: 1, remaining: 1 });
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toMatchObject({ screenShare: { state: 'revoking' } });
  });

  it('cleans expired infrastructure receipts and tokens while keeping future records', async () => {
    for (const collection of [
      'auth_sessions',
      'password_reset_tokens',
      'webhook_receipts',
      'rate_limits',
    ]) {
      await db.collection(collection).insertOne({
        tokenHash: 'expired',
        eventId: 'expired',
        purgeAt: deadline,
        expiresAt: deadline,
      });
      await db.collection(collection).insertOne({
        tokenHash: 'future',
        eventId: 'future',
        purgeAt: new Date(at.getTime() + 1000),
        expiresAt: new Date(at.getTime() + 1000),
      });
    }
    expect(await run()).toEqual({ processed: 4, remaining: 0 });
    for (const collection of [
      'auth_sessions',
      'password_reset_tokens',
      'webhook_receipts',
      'rate_limits',
    ])
      expect(await db.collection(collection).countDocuments({})).toBe(1);
  });

  it('skips open rooms inside the 6s presence cooldown unless a deadline or active screen-share expired', async () => {
    const recentCheckedAt = new Date(at.getTime() - 1000);
    const expiredSessionId = new ObjectId();
    await db.collection('practice_sessions').insertMany([
      {
        ...preparingSession(at),
        status: 'active',
        startedAt: at,
        deckVersionId: new ObjectId(),
        presenceCheckedAt: recentCheckedAt,
      },
      {
        ...preparingSession(new Date(at.getTime() - 400_000)),
        _id: expiredSessionId,
        roomName: 'expired-inside-cooldown',
        presenceCheckedAt: recentCheckedAt,
      },
    ]);
    expect(await run()).toEqual({ processed: 1, remaining: 0 });
    expect(listMediaParticipants).not.toHaveBeenCalled();
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toMatchObject({ status: 'active' });
    expect(
      await db
        .collection('practice_sessions')
        .findOne({ _id: expiredSessionId }),
    ).toMatchObject({ status: 'ended' });
  });

  it('revokes an active screen share past publishGraceUntil even inside the presence cooldown', async () => {
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(at),
      status: 'active',
      startedAt: at,
      deckVersionId: new ObjectId(),
      presenceCheckedAt: at,
      screenShare: {
        state: 'active',
        ownerKey: userKey,
        version: 1,
        publishGraceUntil: new Date(at.getTime() - 1000),
      },
    });
    expect(await run()).toEqual({ processed: 1, remaining: 0 });
    expect(
      await db.collection('practice_sessions').findOne({ _id: SESSION_ID }),
    ).toMatchObject({ screenShare: { state: 'idle', version: 2 } });
  });

  it('counts an expired invite request and its actor reservation as one coordination work item', async () => {
    const invitationId = new ObjectId();
    const requestId = new ObjectId();
    await db.collection('invitations').insertOne({
      _id: invitationId,
      hostKey: userKey,
      code: 'single-item',
      status: 'used',
      expiresAt: deadline,
    });
    await db.collection('invite_requests').insertOne({
      _id: requestId,
      invitationId,
      requesterKey: 'user:requester-1',
      status: 'pending',
      version: 0,
      expiresAt: deadline,
    });
    await db.collection('actor_states').insertOne(
      /** @type {any} */ ({
        _id: 'user:requester-1',
        mode: 'requestingInvite',
        resourceId: String(requestId),
        version: 0,
      }),
    );
    expect(await run()).toEqual({ processed: 1, remaining: 0 });
  });

  it('does not count a guest root blocked on a live actor reservation as processed', async () => {
    await db.collection('practice_sessions').insertOne({
      ...preparingSession(at),
      status: 'active',
      startedAt: at,
      deckVersionId: new ObjectId(),
      presenceCheckedAt: at,
    });
    await db.collection('guest_sessions').insertOne({
      _id: guestId,
      credentialHash: hashGuestCredential(credential),
      practiceSessionId: SESSION_ID,
      status: 'expired',
      version: 1,
      cleanupState: 'pending',
      expiresAt: deadline,
    });
    await db.collection('actor_states').insertOne(
      /** @type {any} */ ({
        _id: ownerKey,
        mode: 'inSession',
        resourceId: String(SESSION_ID),
        version: 1,
      }),
    );
    expect(await run()).toEqual({ processed: 0, remaining: 1 });
    expect(
      await db.collection('guest_sessions').findOne({ _id: guestId }),
    ).not.toBeNull();
  });
});
