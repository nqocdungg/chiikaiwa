import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import mongoose from 'mongoose';
import { withTransaction } from '../database.js';
import {
  normalizePublishPayload,
  validateSeedDataset,
} from '../../modules/content/content-validator.js';
import { hideContentItemCas } from '../../modules/content/content-repository.js';
import { assertDatabaseNotProtected } from './seed-content.js';
import manifest from './topic-content-v3.json' with { type: 'json' };
import legacyVersions from './legacy-seed-version-ids.json' with { type: 'json' };
import legacyManifest from './topic-content-v2.json' with { type: 'json' };

const { ObjectId } = mongoose.Types;
const { EJSON } = mongoose.mongo.BSON;
const groups = {
  knowledge: 'knowledges',
  question: 'questions',
  scenario: 'scenarios',
  deck: 'decks',
};
const kinds = Object.keys(groups);
const entries = kinds.flatMap((kind) =>
  manifest.entries.filter((entry) => entry.kind === kind),
);
const activeByContent = new Map(
  entries.map((entry) => [entry.contentId, entry]),
);
const legacyByContent = new Map(
  /** @type {[string, Set<string>][]} */ (
    Object.entries(legacyVersions).map(([id, versions]) => [
      id,
      new Set(versions),
    ])
  ),
);
for (const entry of legacyManifest.entries) {
  const ids = legacyByContent.get(entry.contentId) ?? new Set();
  ids.add(entry.versionId);
  legacyByContent.set(entry.contentId, ids);
}
for (const table of [
  manifest.metadata.revisionMigrationFromV1ToV2BySeedKey,
  manifest.metadata.revisionMigrationBySeedKey,
]) {
  for (const { contentId, previousVersionId, newVersionId } of Object.values(
    table,
  )) {
    const ids = legacyByContent.get(contentId) ?? new Set();
    ids.add(previousVersionId);
    ids.add(newVersionId);
    legacyByContent.set(contentId, ids);
  }
}

const dataset = Object.fromEntries(
  Object.entries(groups).map(([kind, group]) => [
    group,
    entries
      .filter((entry) => entry.kind === kind)
      .map(({ contentId, versionId, payload }) => ({
        ...payload,
        contentId,
        versionId,
        revision: 1,
      })),
  ]),
);
const payloads = new Map(
  entries.map(({ kind, versionId, payload }) => [
    versionId,
    normalizePublishPayload(kind, payload),
  ]),
);
const translations = new Map([
  ...Object.entries(legacyManifest.metadata.scenarioVietnameseByVersionId),
  ...Object.entries(manifest.metadata.scenarioVietnameseByVersionId),
]);

/** @typedef {import('mongoose').mongo.Db} Db */
/** @typedef {import('mongoose').ClientSession} ClientSession */
/** @typedef {{kind: string, contentId: string, versionId: string, action: 'publish' | 'hide' | 'keep' | 'preserve' | 'conflict', revision?: number, reason?: string, seedKey?: string}} SeedAction */

export class SeedMigrationError extends Error {}

const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\]):[0-9]+$/u;

/** @param {import('mongoose').mongo.Db} db */
export async function assertLocalTopicSeedDatabase(db) {
  assertDatabaseNotProtected(db);
  if (db !== mongoose.connection.db)
    throw new SeedMigrationError(
      'Database không thuộc kết nối seed hiện hành.',
    );
  const uri = process.env.MONGODB_URI ?? '';
  const host = uri
    .match(/^mongodb:\/\/([^/?#]+)(?=[/?#]|$)/u)?.[1]
    ?.split('@')
    .at(-1);
  if (process.env.NODE_ENV === 'production' || !host || !loopback.test(host)) {
    throw new SeedMigrationError(
      'Chỉ ghi vào replica set loopback local của môi trường development/test.',
    );
  }
  const hello = await db.command({ hello: 1 });
  if (
    !hello.setName ||
    !Array.isArray(hello.hosts) ||
    hello.hosts.length !== 1 ||
    !loopback.test(hello.hosts[0]) ||
    hello.passives?.length ||
    hello.arbiters?.length
  ) {
    throw new SeedMigrationError(
      'Replica set được kết nối phải có đúng một thành viên loopback.',
    );
  }
}

/** @param {Db} db */
export async function assertAtlasDevTopicSeedDatabase(db) {
  const uri = process.env.MONGODB_URI ?? '';
  if (
    db !== mongoose.connection.db ||
    db.databaseName !== 'chiikaiwa_dev' ||
    process.env.NODE_ENV !== 'development' ||
    !uri.startsWith('mongodb+srv://') ||
    !new URL(uri).hostname.endsWith('.mongodb.net')
  ) {
    throw new SeedMigrationError(
      'Chế độ này yêu cầu Atlas chiikaiwa_dev với NODE_ENV=development.',
    );
  }
  const hello = await db.command({ hello: 1 });
  if (!hello.setName || !hello.isWritablePrimary) {
    throw new SeedMigrationError(
      'Atlas chiikaiwa_dev phải kết nối được tới primary của replica set.',
    );
  }
  return { srvHostname: new URL(uri).hostname, replicaSet: hello.setName };
}

/** @param {string[]} ids */
function objectIds(ids) {
  return ids.map((id) => new ObjectId(id));
}

/** @param {Record<string, any>} left @param {Record<string, any>} right */
function samePayload(left, right) {
  if (!left || !right) return false;
  // The retired importer wrote a null reading for some grammar records.
  const { reading: leftReading, ...leftFields } = left;
  const { reading: rightReading, ...rightFields } = right;
  return (
    (leftReading ?? undefined) === (rightReading ?? undefined) &&
    isDeepStrictEqual(leftFields, rightFields)
  );
}

/** @param {Db} db @param {ClientSession} [session] */
export async function inspectTopicSeedV3(db, session) {
  const validation = validateSeedDataset(dataset);
  if (!validation.isValid)
    throw new SeedMigrationError(validation.errors.join('\n'));
  const candidateIds = objectIds([
    ...new Set([...activeByContent.keys(), ...legacyByContent.keys()]),
  ]);
  const wantedVersionIds = objectIds(entries.map(({ versionId }) => versionId));
  const find = { session, sort: /** @type {const} */ ({ _id: 1 }) };
  const items = await db
    .collection('content_items')
    .find({ _id: { $in: candidateIds } }, find)
    .toArray();
  const versions = await db
    .collection('content_versions')
    .find(
      {
        $or: [
          { contentId: { $in: candidateIds } },
          { _id: { $in: wantedVersionIds } },
        ],
      },
      find,
    )
    .toArray();
  const byContent = new Map(items.map((item) => [String(item._id), item]));
  const byVersion = new Map(
    versions.map((version) => [String(version._id), version]),
  );
  /** @type {Map<string, typeof versions>} */
  const history = new Map();
  for (const version of versions) {
    const id = String(version.contentId);
    const rows = history.get(id) ?? [];
    rows.push(version);
    history.set(id, rows);
  }
  const admin = await db
    .collection('users')
    .findOne(
      { role: 'admin', status: 'active' },
      { session, sort: { _id: 1 }, projection: { _id: 1 } },
    );

  /** @type {SeedAction[]} */
  const actions = [];
  /** @type {Record<string,number>} */
  const active = Object.fromEntries(kinds.map((kind) => [kind, 0]));
  /** @type {Record<string,number>} */
  const historicalVersions = { ...active };
  const knownVersions = versions.filter((version) => {
    const id = String(version.contentId);
    return (
      activeByContent.get(id)?.versionId === String(version._id) ||
      legacyByContent.get(id)?.has(String(version._id))
    );
  });
  for (const version of knownVersions) historicalVersions[version.kind]++;
  for (const item of items) {
    const version = byVersion.get(String(item.publishedVersionId));
    if (
      item.status === 'published' &&
      version?.kind === item.kind &&
      String(version?.contentId) === String(item._id) &&
      (activeByContent.get(String(item._id))?.versionId ===
        String(version?._id) ||
        legacyByContent.get(String(item._id))?.has(String(version?._id)))
    ) {
      active[item.kind]++;
    }
  }

  for (const { contentId, versionId, kind, seedKey } of entries) {
    const item = byContent.get(contentId);
    const rows = history.get(contentId) ?? [];
    const current = byVersion.get(String(item?.publishedVersionId));
    const target = byVersion.get(versionId);
    const owned =
      (versionId === String(current?._id) ||
        legacyByContent.get(contentId)?.has(String(current?._id))) &&
      current?.kind === kind &&
      String(current.contentId) === contentId;
    const identity = { contentId, versionId, kind, seedKey };
    if (
      target &&
      (String(target.contentId) !== contentId ||
        target.kind !== kind ||
        !samePayload(
          target.payload,
          /** @type {Record<string,any>} */ (payloads.get(versionId)),
        ))
    ) {
      actions.push({
        ...identity,
        action: 'conflict',
        reason: 'VersionId v3 đã có payload hoặc chủ sở hữu khác.',
      });
    } else if (
      item &&
      (!owned ||
        item.kind !== kind ||
        item.status !== 'published' ||
        !Number.isSafeInteger(item.version) ||
        item.latestRevision !== current?.revision)
    ) {
      actions.push({
        ...identity,
        action: 'conflict',
        reason:
          'Con trỏ, trạng thái hoặc revision hiện hành cần Admin đối chiếu.',
      });
    } else if (item && String(item.publishedVersionId) === versionId) {
      actions.push({ ...identity, action: 'keep', revision: target?.revision });
    } else if (
      target ||
      rows.some(
        (row) =>
          !legacyByContent.get(contentId)?.has(String(row._id)) ||
          row.kind !== kind,
      )
    ) {
      actions.push({
        ...identity,
        action: 'conflict',
        reason:
          'Có revision ngoài chuỗi seed hoặc revision v3 chưa được trỏ tới.',
      });
    } else {
      const revision = Math.max(0, ...rows.map((row) => row.revision)) + 1;
      actions.push({ ...identity, action: 'publish', revision });
    }
  }
  for (const item of items.toSorted(
    (a, b) => kinds.indexOf(b.kind) - kinds.indexOf(a.kind),
  )) {
    const contentId = String(item._id);
    if (activeByContent.has(contentId)) continue;
    const versionId = String(item.publishedVersionId);
    const current = byVersion.get(versionId);
    const owned =
      legacyByContent.get(contentId)?.has(versionId) &&
      current?.kind === item.kind &&
      String(current?.contentId) === contentId;
    actions.push({
      contentId,
      versionId,
      kind: item.kind,
      action:
        owned &&
        item.status === 'published' &&
        Number.isSafeInteger(item.version)
          ? 'hide'
          : 'preserve',
      revision: current?.revision,
    });
  }

  const versionRefs = knownVersions.map(({ _id }) => _id);
  const contentRefs = objectIds([
    ...new Set(knownVersions.map(({ contentId }) => String(contentId))),
  ]);
  const cardKeys = contentRefs.map((id) => 'knowledge:' + String(id));
  const versionRef = { $in: versionRefs };
  const contentRef = { $in: contentRefs };
  const cardRef = { $in: cardKeys };
  const sessionCards = await db
    .collection('session_cards')
    .find({ scenarioVersionId: versionRef }, find)
    .toArray();
  const practiceSessions = await db
    .collection('practice_sessions')
    .find(
      {
        $or: [
          { deckVersionId: versionRef },
          { _id: { $in: sessionCards.map(({ sessionId }) => sessionId) } },
        ],
      },
      find,
    )
    .toArray();
  const sessionIds = practiceSessions.map(({ _id }) => _id);
  const referenceFilters = {
    session_personal: { sessionId: { $in: sessionIds } },
    saved_items: { knowledgeId: contentRef },
    saved_sources: {
      $or: [
        { knowledgeId: contentRef },
        { knowledgeVersionId: versionRef },
        { scenarioVersionId: versionRef },
        { deckVersionId: versionRef },
      ],
    },
    card_progress: { cardKey: cardRef },
    review_logs: {
      $or: [{ cardKey: cardRef }, { contentVersionId: versionRef }],
    },
    deck_entries: { cardKey: cardRef },
    quiz_attempts: {
      $or: [
        { deckVersionId: versionRef },
        { 'questions.questionVersionId': versionRef },
        { 'questions.knowledgeVersionIds': versionRef },
        { sourceSessionId: { $in: sessionIds } },
      ],
    },
    custom_content_items: {
      _id: { $nin: candidateIds },
      $or: [
        { 'draftPayload.scenarioVersionIds': versionRef },
        { 'draftPayload.knowledgeVersionIds': versionRef },
        { 'draftPayload.questionVersionIds': versionRef },
      ],
    },
  };
  /** @type {Record<string, import('mongoose').mongo.Document[]>} */
  const related = {
    practice_sessions: practiceSessions,
    session_cards: sessionCards,
  };
  for (const [name, filter] of Object.entries(referenceFilters)) {
    const collection = name === 'custom_content_items' ? 'content_items' : name;
    related[name] = await db
      .collection(collection)
      .find(filter, find)
      .toArray();
  }
  related.custom_content_versions = await db
    .collection('content_versions')
    .find(
      {
        contentId: { $nin: candidateIds },
        $or: [
          { 'payload.scenarioVersionIds': versionRef },
          { 'payload.knowledgeVersionIds': versionRef },
          { 'payload.questionVersionIds': versionRef },
        ],
      },
      find,
    )
    .toArray();
  const scenarioIds = objectIds([...translations.keys()]);
  const localizations = await db
    .collection('scenario_translations')
    .find({ _id: { $in: scenarioIds } }, find)
    .toArray();
  const localizationByVersion = new Map(
    localizations.map(({ _id, ...payload }) => [String(_id), payload]),
  );
  for (const action of actions) {
    if (
      action.kind !== 'scenario' ||
      action.action === 'conflict' ||
      !action.seedKey
    )
      continue;
    const localization = localizationByVersion.get(action.versionId);
    if (
      localization &&
      !isDeepStrictEqual(localization, translations.get(action.versionId))
    ) {
      action.action = 'conflict';
      action.reason = 'Bản dịch hiện có khác nội dung sidecar v3.';
    }
  }
  const summary = {
    database: db.databaseName,
    active,
    versions: historicalVersions,
    actions: Object.fromEntries(
      ['publish', 'hide', 'keep', 'preserve', 'conflict'].map((action) => [
        action,
        actions.filter((item) => item.action === action).length,
      ]),
    ),
    references: Object.fromEntries(
      Object.entries(related).map(([name, rows]) => [name, rows.length]),
    ),
    activeSessions: related.practice_sessions.filter(
      ({ status }) => status !== 'ended',
    ).length,
    activeQuizzes: related.quiz_attempts.filter(
      ({ status }) => status === 'inProgress',
    ).length,
    hasActiveAdmin: Boolean(admin),
  };
  const snapshot = {
    database: db.databaseName,
    adminId: admin?._id,
    items,
    versions,
    localizations,
    related,
  };
  return {
    actions,
    summary,
    snapshot,
    fingerprint: createHash('sha256')
      .update(EJSON.stringify(snapshot, { relaxed: false }))
      .digest('hex'),
  };
}

/**
 * @param {Db} db
 * @param {Awaited<ReturnType<typeof inspectTopicSeedV3>>} reviewed
 * @param {{ atlasDev?: boolean }} [options]
 */
export async function applyTopicSeedV3(
  db,
  reviewed,
  { atlasDev = false } = {},
) {
  if (atlasDev) await assertAtlasDevTopicSeedDatabase(db);
  else await assertLocalTopicSeedDatabase(db);
  const versions = db.collection('content_versions');
  const indexes = await versions.indexes();
  if (
    !indexes.some(
      ({ key, unique }) =>
        unique && isDeepStrictEqual(key, { contentId: 1, revision: 1 }),
    )
  ) {
    throw new SeedMigrationError(
      'Cần chạy migration để tạo unique index contentId–revision.',
    );
  }
  const now = new Date();
  return withTransaction(async (session) => {
    const plan = await inspectTopicSeedV3(db, session);
    if (plan.fingerprint !== reviewed.fingerprint) {
      throw new SeedMigrationError(
        'Dữ liệu đã đổi từ lúc backup. Hãy tạo dry-run và backup mới.',
      );
    }
    const adminId = plan.snapshot.adminId;
    if (!adminId || plan.summary.actions.conflict) {
      throw new SeedMigrationError(
        'Seed yêu cầu Admin hoạt động và không có xung đột định danh/revision.',
      );
    }
    const items = db.collection('content_items');
    const currentItems = new Map(
      plan.snapshot.items.map((item) => [String(item._id), item]),
    );
    const previousVersions = new Map(
      plan.snapshot.versions.map((version) => [String(version._id), version]),
    );
    for (const kind of kinds) {
      const publications = plan.actions.filter(
        (entry) => entry.kind === kind && entry.action === 'publish',
      );
      if (!publications.length) continue;
      const revisions = [];
      /** @type {import('mongoose').mongo.AnyBulkWriteOperation[]} */
      const itemWrites = [];
      for (const { contentId, versionId, revision } of publications) {
        const _id = new ObjectId(contentId);
        const publishedVersionId = new ObjectId(versionId);
        const item = currentItems.get(contentId);
        const payload = payloads.get(versionId);
        revisions.push({
          _id: publishedVersionId,
          contentId: _id,
          kind,
          revision,
          payload,
          publishedAt: now,
          publishedBy: adminId,
        });
        const fields = {
          status: 'published',
          publishedVersionId,
          latestRevision: revision,
          updatedAt: now,
          updatedBy: adminId,
          ...(kind === 'deck'
            ? { level: payload?.level, title: payload?.title }
            : {}),
        };
        if (item) {
          const previous = previousVersions.get(
            String(item.publishedVersionId),
          );
          const draft = item.draftPayload;
          const matchesSeed =
            !draft ||
            (previous &&
              samePayload(
                normalizePublishPayload(kind, draft),
                previous.payload,
              ));
          itemWrites.push({
            updateOne: {
              filter: { _id, version: item.version },
              update: {
                $set: {
                  ...fields,
                  ...(matchesSeed ? { draftPayload: payload } : {}),
                },
                $inc: { version: 1 },
              },
            },
          });
        } else {
          itemWrites.push({
            insertOne: {
              document: {
                _id,
                ...fields,
                kind,
                draftPayload: payload,
                version: 0,
                createdAt: now,
                createdBy: adminId,
              },
            },
          });
        }
      }
      await versions.insertMany(revisions, { session });
      const result = await items.bulkWrite(itemWrites, { session });
      if (result.insertedCount + result.matchedCount !== itemWrites.length) {
        throw new SeedMigrationError('Học liệu đã thay đổi trong lúc seed.');
      }
    }

    for (const { contentId, action } of plan.actions) {
      const item = currentItems.get(contentId);
      if (action !== 'hide' || !item) continue;
      const result = await hideContentItemCas(
        db,
        { id: item._id, expectedVersion: item.version, adminId, now },
        { session },
      );
      if (result.status !== 'ok') {
        throw new SeedMigrationError('Học liệu cũ đã thay đổi trong lúc seed.');
      }
    }
    const localized = new Set(
      plan.snapshot.localizations.map(({ _id }) => String(_id)),
    );
    const allVersions = new Set([
      ...plan.snapshot.versions
        .filter(({ kind }) => kind === 'scenario')
        .map(({ _id }) => String(_id)),
      ...entries
        .filter(({ kind }) => kind === 'scenario')
        .map(({ versionId }) => versionId),
    ]);
    const newTranslations = [...translations]
      .filter(([id]) => allVersions.has(id) && !localized.has(id))
      .map(([id, translation]) => ({ _id: new ObjectId(id), ...translation }));
    if (newTranslations.length) {
      await db
        .collection('scenario_translations')
        .insertMany(newTranslations, { session });
    }
    const after = await inspectTopicSeedV3(db, session);
    if (after.summary.actions.keep !== entries.length) {
      throw new SeedMigrationError(
        'Không thể xác nhận đủ revision v3 đã xuất bản.',
      );
    }
    return after.summary;
  });
}
