import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
const output = resolve(process.argv[2] ?? '.cache/qa007');
const state = JSON.parse(
  await readFile(join(output, 'stack-state.json'), 'utf8'),
);
const require = createRequire(`${state.root}/package.json`);
const { MongoClient, ObjectId } = require('mongodb');
assert.ok(
  /^mongodb:\/\/(127\.0\.0\.1|localhost):[0-9]+\//.test(state.uri),
  'Only a disposable loopback MongoDB is allowed',
);
const mongo = await MongoClient.connect(state.uri);
const db = mongo.db(state.database);
assert.equal(db.databaseName, 'chiikaiwa_qa007_test');
assert.ok(
  await db
    .collection('_qa007_run')
    .findOne({ _id: state.runId, build: state.build }),
  'Missing marker for this disposable QA run',
);
// This runner owns a fresh disposable test database; never run against app data.
for (const name of [
  'saved_items',
  'saved_sources',
  'card_progress',
  'review_logs',
  'quiz_attempts',
  'operation_receipts',
  'rate_limits',
])
  await db.collection(name).deleteMany({});
await db
  .collection('statistics')
  .updateOne(
    { _id: 'lifetime' },
    { $set: { reviewCount: 0, submittedQuizCount: 0 } },
  );
await db
  .collection('content_items')
  .updateOne(
    { _id: new ObjectId('672000000000000000001001') },
    { $set: { status: 'published' } },
  );
const results = [];
const requests = [];
async function check(name, run) {
  try {
    await run();
    results.push({ name, result: 'Passed' });
  } catch (error) {
    results.push({ name, result: 'Failed', error: error.message });
    throw error;
  }
}
function client() {
  const jar = new Map();
  let csrf;
  async function call(method, path, body, key) {
    const response = await fetch(`${state.apiOrigin}/api/v1${path}`, {
      method,
      headers: {
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(method !== 'GET'
          ? {
              'Content-Type': 'application/json',
              Origin: state.origin,
              'X-CSRF-Token': csrf ?? '',
              'Idempotency-Key': key ?? randomUUID(),
            }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const at = pair.indexOf('=');
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    const envelope = text ? JSON.parse(text) : {};
    requests.push({
      method,
      path,
      status: response.status,
      code: envelope.error?.code,
    });
    return { status: response.status, ...envelope };
  }
  return {
    call,
    async login(name) {
      csrf = (await call('GET', '/auth/csrf')).data.csrfToken;
      const login = await call('POST', '/auth/login', {
        email: `${name}@qa007.example.test`,
        password: 'Qa007TestPass2026!',
      });
      assert.equal(login.status, 200);
      csrf = (await call('GET', '/auth/csrf')).data.csrfToken;
    },
  };
}
const learner = client(),
  partner = client(),
  admin = client();
let saved, review, oldQuiz;
const scope = { type: 'topic', topicVersionId: state.topicVersionId };
const cardKey = `knowledge:${state.knowledgeId}`;
const ownerKey = `user:${state.users[0].id}`;
const payload = {
  knowledgeVersionId: state.knowledgeVersionId,
  deckVersionId: state.topicVersionId,
};
try {
  await Promise.all([
    learner.login('learner'),
    partner.login('partner'),
    admin.login('admin'),
  ]);
  await check('Published catalog and learner/Admin RBAC', async () => {
    const catalog = await learner.call('GET', '/topics');
    assert.equal(catalog.status, 200);
    assert.ok(
      catalog.data.items.some(
        (item) => item.versionId === state.topicVersionId,
      ),
    );
    assert.equal((await learner.call('GET', '/admin/content')).status, 403);
  });
  await check(
    'Repeated saves have one saved item and one topic source',
    async () => {
      saved = await learner.call('POST', '/me/saved-items', payload);
      assert.equal(saved.status, 200);
      const twice = await learner.call('POST', '/me/saved-items', payload);
      assert.equal(twice.status, 200);
      assert.equal(saved.data.id, twice.data.id);
      assert.equal(
        await db
          .collection('saved_items')
          .countDocuments({ ownerKey, isSaved: true }),
        1,
      );
      assert.equal(
        await db.collection('saved_sources').countDocuments({ ownerKey }),
        1,
      );
    },
  );
  await check(
    'Saved list/source isolation between two real accounts',
    async () => {
      const foreign = await partner.call('GET', '/me/saved-items');
      assert.deepEqual(foreign.data.items, []);
      const sources = await partner.call(
        'GET',
        `/me/saved-items/${saved.data.id}/sources`,
      );
      assert.equal(sources.status, 404);
      const own = await learner.call(
        'GET',
        `/me/saved-items/${saved.data.id}/sources`,
      );
      assert.equal(own.status, 200);
      assert.equal(own.data.items.length, 1);
    },
  );
  await check(
    'Query/reveal preview does not create progress, review logs or counters',
    async () => {
      const before = await db
        .collection('statistics')
        .findOne({ _id: 'lifetime' });
      for (const scopeValue of [scope, { type: 'saved' }]) {
        const query = await learner.call('POST', '/study/cards/query', {
          scope: scopeValue,
          mode: 'all',
        });
        assert.equal(query.status, 200);
        assert.ok(query.data.items.some((card) => card.cardKey === cardKey));
        const reveal = await learner.call('POST', '/study/cards/reveal', {
          scope: scopeValue,
          cardKey,
        });
        assert.equal(reveal.status, 200);
        assert.deepEqual(
          reveal.data.preview.map((item) => item.rating),
          [1, 2, 3],
        );
      }
      assert.equal(
        await db.collection('card_progress').countDocuments({ ownerKey }),
        0,
      );
      assert.equal(
        await db.collection('review_logs').countDocuments({ ownerKey }),
        0,
      );
      assert.equal(
        (await db.collection('statistics').findOne({ _id: 'lifetime' }))
          .reviewCount,
        before.reviewCount,
      );
    },
  );
  await check(
    'One review, idempotent replay and stale-ticket conflict',
    async () => {
      const opened = await learner.call('POST', '/study/cards/reveal', {
        scope,
        cardKey,
      });
      const body = { reviewTicket: opened.data.reviewTicket, rating: 3 };
      const key = randomUUID();
      review = await learner.call('POST', '/study/reviews', body, key);
      assert.equal(review.status, 201);
      const replay = await learner.call('POST', '/study/reviews', body, key);
      assert.equal(replay.status, 201);
      assert.deepEqual(replay.data, review.data);
      const stale = await learner.call('POST', '/study/reviews', body);
      assert.equal(stale.status, 409);
      assert.equal(
        await db
          .collection('review_logs')
          .countDocuments({ ownerKey, cardKey }),
        1,
      );
      assert.equal(
        (await db.collection('statistics').findOne({ _id: 'lifetime' }))
          .reviewCount,
        1,
      );
    },
  );
  await check(
    'Topic/saved share progress; unsave/resave preserves progress',
    async () => {
      const topic = await learner.call('POST', '/study/cards/query', {
        scope,
        mode: 'all',
      });
      const savedScope = await learner.call('POST', '/study/cards/query', {
        scope: { type: 'saved' },
        mode: 'all',
      });
      assert.deepEqual(
        topic.data.items.find((c) => c.cardKey === cardKey).progress,
        savedScope.data.items.find((c) => c.cardKey === cardKey).progress,
      );
      const before = await db
        .collection('card_progress')
        .findOne({ ownerKey, cardKey });
      const item = await db
        .collection('saved_items')
        .findOne({ _id: new ObjectId(saved.data.id) });
      const removed = await learner.call(
        'DELETE',
        `/me/saved-items/${saved.data.id}?expectedVersion=${item.version}`,
      );
      assert.equal(removed.status, 204);
      assert.equal(
        (await learner.call('POST', '/me/saved-items', payload)).status,
        200,
      );
      assert.deepEqual(
        await db.collection('card_progress').findOne({ ownerKey, cardKey }),
        before,
      );
    },
  );
  await check(
    'Create old quiz snapshot for DB-T09; no answer keys before submission',
    async () => {
      oldQuiz = await learner.call('POST', '/quizzes', {
        deckVersionId: state.topicVersionId,
      });
      assert.equal(oldQuiz.status, 201);
      for (const question of oldQuiz.data.questions) {
        assert.equal(question.correctOptionId, undefined);
        assert.equal(question.acceptedAnswers, undefined);
      }
    },
  );
  await check(
    'Incomplete scenario publish fails without partial immutable revision',
    async () => {
      const draft = await admin.call('POST', '/admin/content', {
        kind: 'scenario',
        draftPayload: {
          title: 'QA007 incomplete',
          context: 'QA test context',
          objective: 'QA test objective',
          roleA: 'Customer',
          roleB: 'Staff',
          hints: ['QA hint'],
          knowledgeVersionIds: [],
          questionVersionIds: [],
        },
      });
      assert.equal(draft.status, 201, JSON.stringify(draft.error));
      const published = await admin.call(
        'POST',
        `/admin/content/${draft.data.id}/publish`,
        { expectedVersion: draft.data.version },
      );
      assert.equal(published.status, 422);
      assert.equal(
        await db
          .collection('content_versions')
          .countDocuments({ contentId: new ObjectId(draft.data.id) }),
        0,
      );
    },
  );
  await check(
    'Publish new knowledge revision keeps old source/quiz and FSRS state (DB-T09)',
    async () => {
      const before = await db
        .collection('card_progress')
        .findOne({ ownerKey, cardKey });
      const old = await db
        .collection('content_versions')
        .findOne({ _id: new ObjectId(state.knowledgeVersionId) });
      const quizBefore = await db
        .collection('quiz_attempts')
        .findOne({ _id: new ObjectId(oldQuiz.data.id) });
      const current = await admin.call(
        'GET',
        `/admin/content/${state.knowledgeId}`,
      );
      assert.equal(current.status, 200);
      const patched = await admin.call(
        'PATCH',
        `/admin/content/${state.knowledgeId}`,
        {
          expectedVersion: current.data.version,
          draftPayload: {
            ...current.data.draftPayload,
            meaning: 'QA007 nghĩa mới',
          },
        },
      );
      assert.equal(patched.status, 200);
      const pub = await admin.call(
        'POST',
        `/admin/content/${state.knowledgeId}/publish`,
        { expectedVersion: patched.data.version },
      );
      assert.equal(pub.status, 200);
      assert.notEqual(pub.data.publishedVersionId, state.knowledgeVersionId);
      const reveal = await learner.call('POST', '/study/cards/reveal', {
        scope,
        cardKey,
      });
      assert.equal(reveal.status, 200);
      assert.ok(reveal.data.back.includes('QA007 nghĩa mới'));
      assert.deepEqual(
        await db.collection('content_versions').findOne({ _id: old._id }),
        old,
      );
      const source = await db.collection('saved_sources').findOne({ ownerKey });
      assert.equal(String(source.knowledgeVersionId), state.knowledgeVersionId);
      assert.deepEqual(
        await db.collection('quiz_attempts').findOne({ _id: quizBefore._id }),
        quizBefore,
      );
      assert.deepEqual(
        await db.collection('card_progress').findOne({ ownerKey, cardKey }),
        before,
      );
    },
  );
  await check(
    'Publishing a changed answer key preserves the existing quiz snapshot (DB-T09)',
    async () => {
      const quizBefore = await db
        .collection('quiz_attempts')
        .findOne({ _id: new ObjectId(oldQuiz.data.id) });
      const original = await db
        .collection('content_versions')
        .findOne({ _id: new ObjectId('e4d68748f314681c7ba3890f') });
      assert.ok(original);
      const snapshot = quizBefore.questions.find(
        (question) =>
          String(question.questionVersionId) === String(original._id),
      );
      assert.ok(snapshot);
      assert.equal(snapshot.correctOptionId, original.payload.correctOptionId);
      const id = String(original.contentId);
      const current = await admin.call('GET', `/admin/content/${id}`);
      assert.equal(current.status, 200);
      const nextAnswer = current.data.draftPayload.options.find(
        (option) => option.id !== current.data.draftPayload.correctOptionId,
      ).id;
      const patched = await admin.call('PATCH', `/admin/content/${id}`, {
        expectedVersion: current.data.version,
        draftPayload: {
          ...current.data.draftPayload,
          correctOptionId: nextAnswer,
          explanation: 'QA007 changed answer key fixture',
        },
      });
      assert.equal(patched.status, 200);
      const published = await admin.call(
        'POST',
        `/admin/content/${id}/publish`,
        { expectedVersion: patched.data.version },
      );
      assert.equal(published.status, 200);
      assert.notEqual(published.data.publishedVersionId, String(original._id));
      const revision = await db
        .collection('content_versions')
        .findOne({ _id: new ObjectId(published.data.publishedVersionId) });
      assert.equal(revision.payload.correctOptionId, nextAnswer);
      assert.notEqual(
        revision.payload.correctOptionId,
        original.payload.correctOptionId,
      );
      assert.deepEqual(
        await db.collection('content_versions').findOne({ _id: original._id }),
        original,
      );
      assert.deepEqual(
        await db.collection('quiz_attempts').findOne({ _id: quizBefore._id }),
        quizBefore,
      );
      assert.deepEqual(
        (await learner.call('GET', `/quizzes/${oldQuiz.data.id}`)).data,
        oldQuiz.data,
      );
    },
  );
  await check(
    'Hide deck removes new selection but preserves prior quiz access',
    async () => {
      const current = await admin.call(
        'GET',
        '/admin/content/672000000000000000001001',
      );
      const hidden = await admin.call(
        'POST',
        '/admin/content/672000000000000000001001/hide',
        { expectedVersion: current.data.version },
      );
      assert.equal(hidden.status, 200);
      const topics = await learner.call('GET', '/topics');
      assert.ok(
        !topics.data.items.some((t) => t.versionId === state.topicVersionId),
      );
      const create = await partner.call('POST', '/quizzes', {
        deckVersionId: state.topicVersionId,
      });
      assert.equal(create.status, 404);
      // Historical saved sources still authorize the original learner after hiding.
      assert.equal(
        (
          await learner.call('POST', '/quizzes', {
            deckVersionId: state.topicVersionId,
          })
        ).status,
        201,
      );
      const old = await learner.call('GET', `/quizzes/${oldQuiz.data.id}`);
      assert.equal(old.status, 200);
    },
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await writeFile(
    join(output, 'http-results.json'),
    JSON.stringify(
      {
        build: state.build,
        applicationCommit: 'c604fbc',
        date: new Date().toISOString(),
        environment: 'local HTTP + MongoDB 8.2.7 replica set, no mocks',
        results,
        requests,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(results, null, 2));
  await mongo.close();
}
