import mongoose from 'mongoose';
import { AppError } from '../../middleware/http-error.js';
import { connectDatabase } from '../../persistence/database.js';
import { toKnowledgeItemDto } from '../content/content-dto.js';
import {
  contentItemsCollection,
  findContentVersionsByIds,
} from '../content/content-repository.js';
import {
  assertDeckVersionSourceAccess,
  assertKnowledgeSourceAccess,
} from '../content/content-service.js';
import { runIdempotentOperation } from '../coordination/coordination-service.js';
import {
  findSavedItem,
  listSavedItems,
  saveKnowledge,
  unsaveKnowledge,
} from './saved-item-repository.js';
import { SavedSource } from './saved-item-models.js';

/** @typedef {import('mongoose').mongo.Db} Db */
/** @typedef {import('mongoose').ClientSession} Transaction */
/** @typedef {import('mongoose').Types.ObjectId} ObjectId */
/** @typedef {Awaited<ReturnType<typeof import('../identity/identity-service.js').resolveIdentityFromCookies>>} Identity */
/** @typedef {NonNullable<Awaited<ReturnType<typeof findSavedItem>>>} SavedItem */
/** @typedef {{knowledgeVersionId: string, deckVersionId: string, sessionId?: string, scenarioVersionId?: string}} SaveInput */
/** @typedef {{size: number, cursor?: string}} PageInput */
/** @typedef {{identity: Identity, getIdentity: () => Promise<Identity>, operationId: string}} WriteInput */

import { guestAccess } from './guest-write-guard.js';

const { ObjectId } = mongoose.Types;

function notFound() {
  return new AppError({
    status: 404,
    code: 'RESOURCE_NOT_FOUND',
    message: 'Không tìm thấy mục đã lưu hoặc nguồn học liệu.',
  });
}

/** @param {unknown} refs @param {ObjectId} id */
function includesId(refs, id) {
  return Array.isArray(refs) && refs.some((ref) => id.equals(ref));
}

/** @param {Db} db @param {Identity} identity @param {SaveInput} input @param {Transaction} session @param {Awaited<ReturnType<typeof guestAccess>>} guest */
async function resolveSaveSource(db, identity, input, session, guest) {
  const deckVersionId = new ObjectId(input.deckVersionId);
  const knowledgeVersionId = new ObjectId(input.knowledgeVersionId);
  const sessionId = input.sessionId && new ObjectId(input.sessionId);
  const scenarioVersionId =
    input.scenarioVersionId && new ObjectId(input.scenarioVersionId);
  if (
    guest &&
    (!guest.deckVersionId.equals(deckVersionId) ||
      (sessionId && !guest.sessionId.equals(sessionId)))
  )
    throw notFound();
  const versions = await findContentVersionsByIds(
    db,
    [
      deckVersionId,
      knowledgeVersionId,
      ...(scenarioVersionId ? [scenarioVersionId] : []),
    ],
    { session },
  );
  const deck = versions.find((row) => deckVersionId.equals(row._id));
  const knowledge = versions.find((row) => knowledgeVersionId.equals(row._id));
  if (
    deck?.kind !== 'deck' ||
    knowledge?.kind !== 'knowledge' ||
    !includesId(deck.payload?.knowledgeVersionIds, knowledgeVersionId)
  )
    throw notFound();

  const parents = await contentItemsCollection(db)
    .find({ _id: { $in: [deck.contentId, knowledge.contentId] } }, { session })
    .toArray();
  const deckItem = parents.find((row) => row._id.equals(deck.contentId));
  const knowledgeItem = parents.find((row) =>
    row._id.equals(knowledge.contentId),
  );
  if (
    deckItem?.kind !== 'deck' ||
    knowledgeItem?.kind !== 'knowledge' ||
    !['published', 'hidden'].includes(deckItem.status) ||
    !['published', 'hidden'].includes(knowledgeItem.status)
  )
    throw notFound();

  if (sessionId && scenarioVersionId) {
    if (!includesId(deck.payload?.scenarioVersionIds, scenarioVersionId))
      throw notFound();
    const trial = await db.collection('practice_sessions').findOne(
      {
        _id: sessionId,
        deckVersionId,
        'members.actorKey': identity.actorKey,
      },
      { session },
    );
    const card =
      trial &&
      (await db.collection('session_cards').findOne(
        {
          sessionId,
          scenarioVersionId,
          drawnAt: { $type: 'date' },
          status: { $in: ['current', 'completed', 'skipped', 'unfinished'] },
        },
        { session },
      ));
    if (!card) throw notFound();
    const scenario = versions.find((row) => scenarioVersionId.equals(row._id));
    if (
      scenario?.kind !== 'scenario' ||
      !includesId(scenario.payload?.knowledgeVersionIds, knowledgeVersionId)
    )
      throw notFound();
  } else {
    await requireSource(() =>
      assertDeckVersionSourceAccess(db, {
        identity,
        deckVersionId,
        parentItem: deckItem,
        session,
        allowAdmin: false,
      }),
    );
    if (knowledgeItem.status === 'hidden') {
      await requireSource(() =>
        assertKnowledgeSourceAccess(db, {
          identity,
          knowledgeId: knowledge.contentId,
          knowledgeVersionId,
          parentItem: knowledgeItem,
          session,
          allowAdmin: false,
        }),
      );
    }
  }
  const source = {
    knowledgeId: /** @type {ObjectId} */ (knowledge.contentId),
    knowledgeVersionId,
    deckVersionId,
    ...(sessionId && scenarioVersionId && { sessionId, scenarioVersionId }),
    purgeAt: guest?.purgeAt,
  };
  return { source, knowledge, knowledgeItem };
}

/** @template T @param {() => Promise<T>} work */
async function requireSource(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError && error.code === 'FORBIDDEN')
      throw notFound();
    throw error;
  }
}

/**
 * Resolve one owner's items together, preserving the order of the saved list.
 * @param {Db} db
 * @param {SavedItem[]} rows
 * @param {Awaited<ReturnType<typeof guestAccess>>} guest
 * @param {Transaction} [session]
 */
async function savedItemDtos(db, rows, guest, session) {
  const parents = await contentItemsCollection(db)
    .find(
      {
        _id: { $in: rows.map((row) => row.knowledgeId) },
        kind: 'knowledge',
        status: { $in: ['published', 'hidden'] },
      },
      { session, projection: { status: 1, publishedVersionId: 1 } },
    )
    .toArray();
  const byId = new Map(parents.map((parent) => [String(parent._id), parent]));
  /** @type {Map<string, ObjectId[]>} */
  const candidates = new Map();
  const restricted = [];
  for (const row of rows) {
    const parent = byId.get(String(row.knowledgeId));
    if (!parent) continue;
    if (guest || parent.status === 'hidden') {
      restricted.push(row._id);
      candidates.set(String(row._id), []);
    } else if (parent.publishedVersionId) {
      candidates.set(String(row._id), [parent.publishedVersionId]);
    }
  }
  if (restricted.length) {
    const sources = await SavedSource.find({
      ownerKey: rows[0].ownerKey,
      savedItemId: { $in: restricted },
      ...(guest && { deckVersionId: guest.deckVersionId }),
    })
      .select('savedItemId knowledgeVersionId')
      .session(session ?? null)
      .lean();
    for (const source of sources) {
      candidates
        .get(String(source.savedItemId))
        ?.push(source.knowledgeVersionId);
    }
  }

  const ids = [...candidates.values()].flat();
  const versions = ids.length
    ? await findContentVersionsByIds(db, ids, { session })
    : [];
  const byVersion = new Map(
    versions.map((version) => [String(version._id), version]),
  );
  return rows.flatMap((row) => {
    const id = String(row._id);
    let latest;
    for (const candidate of candidates.get(id) ?? []) {
      const version = byVersion.get(String(candidate));
      if (
        version?.kind !== 'knowledge' ||
        !row.knowledgeId.equals(version.contentId)
      )
        continue;
      if (!latest || version.revision > latest.revision) latest = version;
    }
    if (!latest) return [];
    return [savedDto(row, latest)];
  });
}

/** @param {SavedItem} row @param {Parameters<typeof toKnowledgeItemDto>[0]} version */
function savedDto(row, version) {
  return {
    id: String(row._id),
    knowledge: toKnowledgeItemDto(version),
    savedAt: row.savedAt.toISOString(),
    version: row.version,
  };
}

/** @param {Db} db @param {SavedItem} item @param {Awaited<ReturnType<typeof resolveSaveSource>>} checked @param {Awaited<ReturnType<typeof guestAccess>>} guest @param {Transaction} session */
async function savedWriteResult(db, item, checked, guest, session) {
  if (!item.knowledgeId.equals(checked.source.knowledgeId)) throw notFound();
  // A deck can still reference an older revision. Only reuse the current published version.
  if (
    !guest &&
    checked.knowledgeItem.status === 'published' &&
    checked.source.knowledgeVersionId.equals(
      checked.knowledgeItem.publishedVersionId,
    )
  ) {
    return savedDto(item, checked.knowledge);
  }
  const [value] = await savedItemDtos(db, [item], guest, session);
  if (!value) throw notFound();
  return value;
}

/** @param {'savedAt'|'createdAt'} field @param {Date} date @param {ObjectId} id */
function olderThan(field, date, id) {
  return {
    $or: [{ [field]: { $lt: date } }, { [field]: date, _id: { $lt: id } }],
  };
}

/** @param {PageInput} page @param {string} context @param {'savedAt'|'createdAt'} field */
function pageFilter({ cursor }, context, field) {
  if (cursor === undefined) return {};
  try {
    const bytes = Buffer.from(cursor, 'base64url');
    const decoded = JSON.parse(bytes.toString('utf8'));
    if (
      bytes.toString('base64url') === cursor &&
      decoded?.context === context &&
      typeof decoded.date === 'string' &&
      typeof decoded.id === 'string' &&
      /^[a-f0-9]{24}$/u.test(decoded.id)
    ) {
      const date = new Date(decoded.date);
      if (date.toISOString() === decoded.date) {
        return olderThan(field, date, new ObjectId(decoded.id));
      }
    }
  } catch {
    // Invalid cursors have one public error.
  }
  throw new AppError({
    status: 400,
    code: 'INVALID_CURSOR',
    message: 'Con trỏ không hợp lệ hoặc không khớp danh sách.',
  });
}

/** @param {string} context @param {string} id @param {string} date */
function nextCursor(context, id, date) {
  return Buffer.from(JSON.stringify({ context, date, id })).toString(
    'base64url',
  );
}

/** @param {Identity} identity @param {PageInput & {sessionId?: string}} page */
export async function readSavedItems(identity, page) {
  const db = await connectDatabase();
  const guest = await guestAccess(db, identity);
  const ownerKey = identity.actorKey;
  if (page.sessionId) {
    const id = new ObjectId(page.sessionId);
    if (
      (guest && !guest.sessionId.equals(id)) ||
      !(await db
        .collection('practice_sessions')
        .findOne({ _id: id, 'members.actorKey': ownerKey }))
    )
      throw notFound();
  }
  const context = JSON.stringify([ownerKey, 'items', page.sessionId ?? null]);
  const filter = pageFilter(page, context, 'savedAt');
  const sourceFilter = {
    ownerKey,
    ...(page.sessionId && { sessionId: new ObjectId(page.sessionId) }),
    ...(guest && { deckVersionId: guest.deckVersionId }),
  };
  const ids =
    page.sessionId || guest
      ? await SavedSource.distinct('savedItemId', sourceFilter)
      : null;
  const items = [];
  let after = filter;
  const batchSize = page.size + 1;
  while (true) {
    const rows = await listSavedItems(ownerKey)
      .find({ ...after, ...(ids && { _id: { $in: ids } }) })
      .limit(batchSize);
    if (!rows.length) break;
    const dtos = await savedItemDtos(db, rows, guest);
    items.push(...dtos);
    if (items.length > page.size) {
      const last = items[page.size - 1];
      return {
        items: items.slice(0, page.size),
        nextCursor: nextCursor(context, last.id, last.savedAt),
      };
    }
    if (rows.length < batchSize) break;
    // Scan past unavailable rows, but expose only the last returned item as cursor.
    const last = rows[rows.length - 1];
    after = olderThan('savedAt', last.savedAt, last._id);
  }
  return { items, nextCursor: null };
}

/** @param {Identity} identity @param {string} id @param {PageInput} page */
export async function readSavedSources(identity, id, page) {
  const db = await connectDatabase();
  const guest = await guestAccess(db, identity);
  const ownerKey = identity.actorKey;
  const savedItemId = new ObjectId(id);
  const context = JSON.stringify([ownerKey, 'sources', id]);
  const filter = pageFilter(page, context, 'createdAt');
  const item = await findSavedItem(ownerKey, savedItemId);
  if (!item) throw notFound();
  const sourceFilter = {
    ownerKey,
    savedItemId,
    knowledgeId: item.knowledgeId,
    ...(guest && { deckVersionId: guest.deckVersionId }),
  };
  const pageRows = await SavedSource.find({ ...sourceFilter, ...filter })
    .sort({ createdAt: -1, _id: -1 })
    .limit(page.size + 1)
    .lean();
  if (guest && !pageRows.length && !(await SavedSource.exists(sourceFilter)))
    throw notFound();
  const hasMore = pageRows.length > page.size;
  const selected = pageRows.slice(0, page.size);
  const last = selected.at(-1);
  return {
    items: selected.map((row) => ({
      knowledgeVersionId: String(row.knowledgeVersionId),
      deckVersionId: String(row.deckVersionId),
      ...(row.sessionId && {
        sessionId: String(row.sessionId),
        scenarioVersionId: String(row.scenarioVersionId),
      }),
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor:
      hasMore && last
        ? nextCursor(context, String(last._id), last.createdAt.toISOString())
        : null,
  };
}

/** @param {WriteInput} write */
async function recheckIdentity({ identity, getIdentity }) {
  const current = await getIdentity();
  if (current.actorKey !== identity.actorKey) {
    throw new AppError({
      status: 401,
      code: 'SESSION_EXPIRED',
      message: 'Danh tính đã thay đổi.',
    });
  }
  return current;
}

/** @param {WriteInput} write @param {SaveInput} input */
export async function upsertSavedItem(write, input) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  /** @type {Identity} */ let current;
  /** @type {Awaited<ReturnType<typeof guestAccess>>} */ let guest;
  return runIdempotentOperation({
    actorKey: ownerKey,
    method: 'POST',
    path: '/api/v1/me/saved-items',
    operationId: write.operationId,
    payload: input,
    authorize: async ({ session, replay }) => {
      current = await recheckIdentity(write);
      guest = await guestAccess(db, current, session, !replay);
    },
    execute: async ({ session }) => {
      const checked = await resolveSaveSource(
        db,
        current,
        input,
        session,
        guest,
      );
      const item = await saveKnowledge(ownerKey, checked.source, session);
      const value = await savedWriteResult(db, item, checked, guest, session);
      return { resultRef: String(item._id), value };
    },
    replay: async ({ receipt, session }) => {
      const checked = await resolveSaveSource(
        db,
        current,
        input,
        session,
        guest,
      );
      if (!receipt.resultRef) throw notFound();
      const item = await findSavedItem(
        ownerKey,
        new ObjectId(receipt.resultRef),
      ).session(session);
      if (!item?.isSaved) throw notFound();
      return savedWriteResult(db, item, checked, guest, session);
    },
  });
}

/** @param {WriteInput} write @param {string} id @param {number} expectedVersion */
export async function removeSavedItem(write, id, expectedVersion) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  const itemId = new ObjectId(id);
  /** @type {Awaited<ReturnType<typeof guestAccess>>} */ let guest;
  await runIdempotentOperation({
    actorKey: ownerKey,
    method: 'DELETE',
    path: `/api/v1/me/saved-items/${id}`,
    operationId: write.operationId,
    payload: { expectedVersion },
    authorize: async ({ session, replay }) => {
      const current = await recheckIdentity(write);
      guest = await guestAccess(db, current, session, !replay);
      if (!(await findSavedItem(ownerKey, itemId).session(session)))
        throw notFound();
      if (
        guest &&
        !(await SavedSource.exists({
          ownerKey,
          savedItemId: itemId,
          deckVersionId: guest.deckVersionId,
        }).session(session))
      )
        throw notFound();
    },
    execute: async ({ session }) => {
      const item = await unsaveKnowledge(
        ownerKey,
        itemId,
        expectedVersion,
        session,
        guest?.purgeAt,
      );
      if (!item) {
        const current = await findSavedItem(ownerKey, itemId).session(session);
        if (!current) throw notFound();
        throw new AppError({
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Mục đã thay đổi. Vui lòng tải lại.',
          details: { currentVersion: current.version },
        });
      }
      return { resultRef: id, value: null };
    },
    replay: async () => null,
  });
}
