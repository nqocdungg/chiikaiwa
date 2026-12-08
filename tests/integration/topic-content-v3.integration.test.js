import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  connectDatabase,
  disconnectDatabase,
} from '../../server/persistence/database.js';
import { up as ensureStatistics } from '../../server/persistence/migrations/20261124000100-ensure-lifetime-statistics.js';
import { up as applyDesignIndexes } from '../../server/persistence/migrations/20261103000100-add-design-indexes.js';
import {
  AVAILABLE_DATASETS,
  seedContentDataset,
} from '../../server/persistence/seed/seed-content.js';
import { prepareTopicContentV2 } from '../../server/persistence/seed/topic-content-v2.js';
import {
  applyTopicSeedV3,
  inspectTopicSeedV3,
} from '../../server/persistence/seed/topic-content-v3.js';
import manifest from '../../server/persistence/seed/topic-content-v3.json' with { type: 'json' };
import {
  getTopicVersionDetail,
  listPublishedTopics,
} from '../../server/modules/content/content-service.js';
import { resolveDeckManifest } from '../../server/modules/content/content-validator.js';
import { projectSession } from '../../server/modules/sessions/session-projection.js';
import {
  createQuiz,
  getQuiz,
  gradeQuizAnswers,
  submitQuiz,
} from '../../server/modules/quiz/quiz-service.js';
import {
  preparingSession,
  SESSION_ACTORS,
} from '../fixtures/session-fixtures.js';

const runNode = promisify(execFile);
const { ObjectId } = mongoose.Types;
const { EJSON } = mongoose.mongo.BSON;
/** @type {MongoMemoryReplSet | undefined} */
let replicaSet;

beforeAll(async () => {
  replicaSet = await MongoMemoryReplSet.create({
    binary: { version: '8.2.7' },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('MONGODB_URI', replicaSet.getUri());
  vi.stubEnv('MONGODB_DB_NAME', 'chiikaiwa_test_reseed_v3');
});

afterAll(async () => {
  await disconnectDatabase();
  await replicaSet?.stop();
  vi.unstubAllEnvs();
});

/** @param {string[]} args */
function cli(args) {
  return runNode(process.execPath, ['scripts/seed.js', ...args], {
    maxBuffer: 3_000_000,
  });
}

it('rejects the Atlas apply mode on a local target before writing a backup', async () => {
  const db = await connectDatabase();
  const directory = await mkdtemp(join(tmpdir(), 'chiikaiwa-atlas-guard-'));
  const backup = join(directory, 'guard.ejson');
  await expect(
    cli([db.databaseName, '--apply-atlas-dev', '--backup', backup]),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining('Atlas chiikaiwa_dev'),
  });
  await expect(readFile(backup)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('backs up and switches the live catalog while preserving revisions and user data', async () => {
  const db = await connectDatabase();
  await applyDesignIndexes(db);
  await ensureStatistics(db);
  const adminId = new ObjectId();
  await db
    .collection('users')
    .insertOne({ _id: adminId, role: 'admin', status: 'active' });
  const old = prepareTopicContentV2();
  expect((await seedContentDataset(db, old, { adminId })).success).toBe(true);
  const legacy = await seedContentDataset(db, AVAILABLE_DATASETS.sample, {
    adminId,
  });
  expect(legacy.success).toBe(true);
  const legacyCount = legacy.records.length;
  const oldDeck = old.decks[0];
  const knowledgeId = new ObjectId(old.knowledges[0].contentId);
  const ownerKey = SESSION_ACTORS[0];
  const progress = {
    _id: new ObjectId(),
    ownerKey,
    cardKey: 'knowledge:' + knowledgeId,
    reps: 3,
  };
  const saved = { _id: new ObjectId(), ownerKey, knowledgeId, isSaved: true };
  const custom = { _id: new ObjectId(), kind: 'deck', status: 'draft' };
  const at = new Date();
  const practice = {
    ...preparingSession(at),
    deckVersionId: new ObjectId(oldDeck.versionId),
  };
  const note = {
    _id: new ObjectId(),
    sessionId: practice._id,
    ownerKey,
    note: 'Ghi chú thử nghiệm',
  };
  const attempt = {
    _id: new ObjectId(),
    ownerKey,
    deckVersionId: practice.deckVersionId,
    status: 'inProgress',
  };
  const records = {
    card_progress: progress,
    saved_items: saved,
    content_items: custom,
    practice_sessions: practice,
    session_personal: note,
    quiz_attempts: attempt,
  };
  for (const [name, doc] of Object.entries(records)) {
    await db.collection(name).insertOne(doc);
  }
  const customSessionId = new ObjectId();
  const practiceOnCustomDeck = {
    ...practice,
    _id: customSessionId,
    originId: new ObjectId(),
    roomName: 'session-' + customSessionId,
    deckVersionId: new ObjectId(),
  };
  const oldCard = {
    _id: new ObjectId(),
    sessionId: practiceOnCustomDeck._id,
    slot: 0,
    scenarioVersionId: new ObjectId(old.scenarios[0].versionId),
    status: 'available',
  };
  await db.collection('practice_sessions').insertOne(practiceOnCustomDeck);
  await db.collection('session_cards').insertOne(oldCard);
  const versions = db.collection('content_versions');
  const historical = await versions.findOne({ _id: practice.deckVersionId });
  expect(historical).not.toBeNull();

  const before = await inspectTopicSeedV3(db);
  const dryRun = await cli([db.databaseName]);
  expect(JSON.parse(dryRun.stdout)).toMatchObject({
    mode: 'dry-run',
    active: before.summary.active,
    actions: { publish: 703, hide: legacyCount, conflict: 0 },
    references: { card_progress: 1, saved_items: 1, session_personal: 1 },
    activeSessions: 2,
    activeQuizzes: 1,
  });
  expect(await versions.countDocuments()).toBe(753 + legacyCount);

  const sidecar = db.collection('scenario_translations');
  const conflictingIndex = await sidecar.createIndex(
    { suggestedMinutes: 1 },
    { unique: true },
  );
  await expect(applyTopicSeedV3(db, before)).rejects.toMatchObject({
    code: 11000,
  });
  expect(await versions.countDocuments()).toBe(753 + legacyCount);
  expect(await sidecar.countDocuments()).toBe(0);
  expect(await inspectTopicSeedV3(db)).toHaveProperty(
    'fingerprint',
    before.fingerprint,
  );
  await sidecar.dropIndex(conflictingIndex);

  const directory = await mkdtemp(join(tmpdir(), 'chiikaiwa-reseed-v3-'));
  const backup = join(directory, 'backup.ejson');
  const applied = await cli([
    db.databaseName,
    '--apply-demo',
    '--backup',
    backup,
  ]);
  const first = JSON.parse(applied.stdout.trim().split(/\r?\n/u).at(-1) ?? '');
  expect(first).toMatchObject({
    mode: 'applied',
    active: { knowledge: 403, question: 501, scenario: 60, deck: 20 },
  });
  expect(await versions.countDocuments()).toBe(1456 + legacyCount);
  expect(await versions.findOne({ _id: historical?._id })).toEqual(historical);
  for (const [name, doc] of Object.entries(records)) {
    expect(await db.collection(name).findOne({ _id: doc._id })).toEqual(doc);
  }

  const snapshot = EJSON.parse(await readFile(backup, 'utf8'));
  const restored = mongoose.connection
    .getClient()
    .db('chiikaiwa_test_reseed_v3_restore');
  await restored.collection('content_items').insertMany(snapshot.items);
  await restored.collection('content_versions').insertMany(snapshot.versions);
  await restored
    .collection('card_progress')
    .insertMany(snapshot.related.card_progress);
  expect(
    await restored
      .collection('content_versions')
      .findOne({ _id: historical?._id }),
  ).toEqual(historical);
  expect(
    await restored.collection('card_progress').findOne({ _id: progress._id }),
  ).toEqual(progress);

  const second = await inspectTopicSeedV3(db);
  expect(second.summary.actions).toMatchObject({
    publish: 0,
    hide: 0,
    keep: 984,
    conflict: 0,
  });
  await applyTopicSeedV3(db, second);
  expect(await inspectTopicSeedV3(db)).toHaveProperty(
    'fingerprint',
    second.fingerprint,
  );

  for (const level of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    const { items } = await listPublishedTopics({ level });
    expect(items).toHaveLength(4);
    for (const { versionId } of items) {
      const detail = await getTopicVersionDetail({ versionId });
      const revision = await versions.findOne({ _id: new ObjectId(versionId) });
      expect(revision?.payload.scenarioVersionIds).toHaveLength(3);
      const { errors } = await resolveDeckManifest(db, revision?.payload);
      expect(errors).toEqual([]);
      expect(detail.level).toBe(level);
      expect(JSON.stringify(detail)).not.toMatch(
        /roleA|roleB|acceptedAnswers|correctOptionId/u,
      );
    }
  }

  const scenarios = manifest.entries.filter(({ kind }) => kind === 'scenario');
  const scenario = scenarios[0];
  const scenarioVersionId = new ObjectId(scenario.versionId);
  const drawn = {
    _id: new ObjectId(),
    sessionId: practice._id,
    scenarioVersionId,
    slot: 0,
    status: 'inProgress',
    roleAKey: SESSION_ACTORS[0],
    roleBKey: SESSION_ACTORS[1],
  };
  await db.collection('session_cards').insertOne(drawn);
  await db.collection('session_cards').insertOne({
    _id: new ObjectId(),
    sessionId: practice._id,
    scenarioVersionId: new ObjectId(scenarios[1].versionId),
    slot: 1,
    status: 'available',
  });
  const translation = await sidecar.findOne({ _id: scenarioVersionId });
  expect(translation).not.toBeNull();
  const session = { ...practice, currentCardId: drawn._id };
  const a = await projectSession(session, SESSION_ACTORS[0], at);
  const b = await projectSession(session, SESSION_ACTORS[1], at);
  expect(a.currentCard).toMatchObject({
    titleVietnamese: translation?.title,
    contextVietnamese: translation?.context,
    objectiveVietnamese: translation?.objective,
    myRole: scenario.payload.roleA,
    myRoleVietnamese: translation?.roleA,
  });
  expect(b.currentCard).toMatchObject({
    titleVietnamese: translation?.title,
    contextVietnamese: translation?.context,
    objectiveVietnamese: translation?.objective,
    myRole: scenario.payload.roleB,
    myRoleVietnamese: translation?.roleB,
  });
  expect(JSON.stringify(a)).not.toContain(translation?.roleB);
  expect(JSON.stringify(a)).not.toContain(scenarios[1].versionId);
  expect(JSON.stringify(b)).not.toContain(translation?.roleA);

  const fairness = manifest.entries.find(
    ({ seedKey }) => seedKey === 'deck/n1/technology/ai-policy/quiz-3',
  );
  const fairnessVersion = await versions.findOne({
    _id: new ObjectId(fairness?.versionId),
  });
  expect(fairnessVersion).not.toBeNull();
  const questionVersionId = String(fairnessVersion?._id);
  const question = { ...fairnessVersion?.payload, questionVersionId };
  for (const answer of ['公正性', 'こうせいせい', '公平性', 'こうへいせい']) {
    expect(
      gradeQuizAnswers(
        [question],
        [{ questionVersionId, text: ' ' + answer + ' ' }],
      ).score,
    ).toBe(1);
  }
  expect(
    gradeQuizAnswers([question], [{ questionVersionId, text: '透明性' }]).score,
  ).toBe(0);

  const byVersion = new Map(
    manifest.entries.map((entry) => [entry.versionId, entry]),
  );
  const quizDeck = manifest.entries.find(({ kind, payload }) => {
    if (kind !== 'deck') return false;
    const types = new Set(
      payload.questionVersionIds
        ?.slice(0, 5)
        .map((id) => byVersion.get(id)?.payload.type),
    );
    return types.has('multipleChoice') && types.has('shortAnswer');
  });
  if (!quizDeck)
    throw new Error('Cần fixture bộ có cả hai loại quiz trong năm câu đầu.');
  const userId = new ObjectId();
  const identity = {
    kind: /** @type {const} */ ('user'),
    role: /** @type {const} */ ('learner'),
    actorKey: 'user:' + userId,
    userId,
    sessionId: new ObjectId(),
    user: { _id: userId },
  };
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.999999);
  const quiz = await createQuiz({
    identity,
    deckVersionId: quizDeck.versionId,
    idempotencyKey: randomUUID(),
  }).finally(() => random.mockRestore());
  /** @type {Array<{questionVersionId: string, type: string, prompt: string}>} */
  const questions = quiz.questions;
  expect(questions).toHaveLength(5);
  expect(
    new Set(questions.map(({ questionVersionId }) => questionVersionId)).size,
  ).toBe(5);
  expect(new Set(questions.map(({ type }) => type))).toEqual(
    new Set(['multipleChoice', 'shortAnswer']),
  );
  expect(JSON.stringify(quiz)).not.toMatch(
    /acceptedAnswers|correctOptionId|explanation/u,
  );
  expect(await getQuiz({ identity, id: quiz.id })).toEqual(quiz);
  const answers = questions.map(({ questionVersionId, type, prompt }) => {
    expect(prompt).toMatch(/[あ-んァ-ヶ一-龯]/u);
    const source = byVersion.get(questionVersionId)?.payload;
    return type === 'multipleChoice'
      ? { questionVersionId, optionId: source?.correctOptionId }
      : { questionVersionId, text: source?.acceptedAnswers?.[0] };
  });
  const submission = {
    identity,
    id: quiz.id,
    expectedVersion: quiz.version,
    answers,
    idempotencyKey: randomUUID(),
  };
  const result = await submitQuiz(submission);
  expect(result).toMatchObject({ status: 'submitted', score: 5, total: 5 });
  expect(JSON.stringify(result)).toMatch(/acceptedAnswers|correctOptionId/u);
  expect(await submitQuiz(submission)).toEqual(result);
}, 120000);
