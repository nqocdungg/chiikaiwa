import mongoose from 'mongoose';
import { AppError } from '../../middleware/http-error.js';
import {
  connectDatabase,
  withTransaction,
} from '../../persistence/database.js';
import { toKnowledgeItemDto } from '../content/content-dto.js';
import { assertKnowledgeSourceAccess } from '../content/content-service.js';
import { runIdempotentOperation } from '../coordination/coordination-service.js';

const { ObjectId } = mongoose.Types;
/** @typedef {import('mongoose').mongo.Db} Db */
/** @typedef {import('mongoose').ClientSession} Session */
/** @typedef {Awaited<ReturnType<typeof import('../identity/identity-service.js').resolveIdentityFromCookies>>} Identity */
/** @typedef {{identity: Identity, getIdentity: () => Promise<Identity>, operationId: string}} Write */
/** @typedef {{size: number, cursor?: string}} Page */
/** @typedef {Record<string, any>} Row */
/** @param {Db} db @param {string} name */
const collection = (db, name) => db.collection(name);
/** @param {string} value */
const id = (value) => new ObjectId(value);
const notFound = () =>
  new AppError({
    status: 404,
    code: 'RESOURCE_NOT_FOUND',
    message: 'Không tìm thấy tài nguyên.',
  });
const deleting = () =>
  new AppError({
    status: 410,
    code: 'RESOURCE_DELETING',
    message: 'Tài nguyên đang được xóa.',
  });
/** @param {number} currentVersion */
const conflict = (currentVersion) =>
  new AppError({
    status: 409,
    code: 'VERSION_CONFLICT',
    message: 'Dữ liệu đã thay đổi. Vui lòng tải lại.',
    details: { currentVersion },
  });

/** @param {Row} row */
export const deckDto = (row) => ({
  id: String(row._id),
  name: row.name,
  version: row.version,
  createdAt: row.createdAt.toISOString(),
});
/** @param {Row} row */
export const manualDto = (row) => ({
  id: String(row._id),
  cardKey: `manual:${row._id}`,
  front: row.front,
  back: row.back,
  version: row.version,
});

/** @param {string | undefined} cursor @param {string} context */
function cursorFilter(cursor, context) {
  if (cursor === undefined) return {};
  try {
    const bytes = Buffer.from(cursor, 'base64url');
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (
      bytes.toString('base64url') === cursor &&
      parsed?.context === context &&
      /^[a-f0-9]{24}$/u.test(parsed.id) &&
      typeof parsed.date === 'string'
    ) {
      const date = new Date(parsed.date);
      if (date.toISOString() === parsed.date)
        return {
          $or: [
            { createdAt: { $lt: date } },
            { createdAt: date, _id: { $lt: id(parsed.id) } },
          ],
        };
    }
  } catch {
    /* One public cursor error. */
  }
  throw new AppError({
    status: 400,
    code: 'INVALID_CURSOR',
    message: 'Con trỏ không hợp lệ.',
  });
}

/** @param {string} context @param {Row} row */
function nextCursor(context, row) {
  return Buffer.from(
    JSON.stringify({
      context,
      date: row.createdAt.toISOString(),
      id: String(row._id),
    }),
  ).toString('base64url');
}

/** @param {Db} db @param {string} name @param {Row} filter @param {string} context @param {Page} page @param {(row: Row) => unknown} dto */
async function list(db, name, filter, context, page, dto) {
  const rows = await collection(db, name)
    .find({ ...filter, ...cursorFilter(page.cursor, context) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(page.size + 1)
    .toArray();
  const selected = rows.slice(0, page.size);
  return {
    items: await Promise.all(selected.map(dto)),
    nextCursor:
      rows.length > page.size && selected.length
        ? nextCursor(context, selected[selected.length - 1])
        : null,
  };
}

/** @param {Db} db @param {string} name @param {string} ownerKey @param {string} value @param {Session} [session] */
async function owned(db, name, ownerKey, value, session) {
  const row = await collection(db, name).findOne(
    { _id: id(value), ownerKey },
    { session },
  );
  if (!row) throw notFound();
  if (row.status === 'deleting') throw deleting();
  return row;
}

/** @param {Write} write */
async function identityGuard(write) {
  const current = await write.getIdentity();
  if (
    current.actorKey !== write.identity.actorKey ||
    current.kind !== 'user' ||
    current.role !== write.identity.role
  )
    throw new AppError({
      status: 401,
      code: 'SESSION_EXPIRED',
      message: 'Phiên đăng nhập đã thay đổi.',
    });
}

/** @template T @param {Write} write @param {string} method @param {string} path @param {unknown} payload @param {(context: {session: Session}) => Promise<{resultRef?: string, value: T}>} execute @param {(context: {session: Session, receipt: Row}) => Promise<T>} replay @returns {Promise<T>} */
function operation(write, method, path, payload, execute, replay) {
  return /** @type {Promise<T>} */ (
    runIdempotentOperation({
      actorKey: write.identity.actorKey,
      method,
      path: `/api/v1${path}`,
      operationId: write.operationId,
      payload,
      authorize: async () => identityGuard(write),
      execute,
      replay,
    })
  );
}

/** @param {Db} db @param {string} name @param {string} ownerKey @param {(resourceId: string, ownerKey: string) => Promise<void>} cleanup */
async function reconcileDeleting(db, name, ownerKey, cleanup) {
  const pending = await collection(db, name)
    .find({ ownerKey, status: 'deleting' }, { projection: { _id: 1 } })
    .limit(10)
    .toArray();
  await Promise.allSettled(
    pending.map((row) => cleanup(String(row._id), ownerKey)),
  );
}

/** @param {Identity} identity @param {Page} page */
export async function listDecks(identity, page) {
  const db = await connectDatabase();
  await reconcileDeleting(db, 'personal_decks', identity.actorKey, cleanupDeck);
  return list(
    db,
    'personal_decks',
    { ownerKey: identity.actorKey, status: 'active' },
    JSON.stringify([identity.actorKey, 'decks']),
    page,
    deckDto,
  );
}

/** @param {Write} write @param {string} name */
export async function createDeck(write, name) {
  const db = await connectDatabase();
  return operation(
    write,
    'POST',
    '/me/decks',
    { name },
    async ({ session }) => {
      const now = new Date();
      const row = {
        _id: new ObjectId(),
        ownerKey: write.identity.actorKey,
        name,
        status: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await collection(db, 'personal_decks').insertOne(row, { session });
      return { resultRef: String(row._id), value: deckDto(row) };
    },
    async ({ session, receipt }) =>
      deckDto(
        await owned(
          db,
          'personal_decks',
          write.identity.actorKey,
          receipt.resultRef,
          session,
        ),
      ),
  );
}

/** @param {Write} write @param {string} deckId @param {number} expectedVersion @param {string} name */
export async function updateDeck(write, deckId, expectedVersion, name) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  return operation(
    write,
    'PATCH',
    `/me/decks/${deckId}`,
    { expectedVersion, name },
    async ({ session }) => {
      const row = await owned(db, 'personal_decks', ownerKey, deckId, session);
      if (row.version !== expectedVersion) throw conflict(row.version);
      const result = await collection(db, 'personal_decks').findOneAndUpdate(
        {
          _id: id(deckId),
          ownerKey,
          status: 'active',
          version: expectedVersion,
        },
        { $set: { name, updatedAt: new Date() }, $inc: { version: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!result) throw conflict(row.version);
      return { resultRef: deckId, value: deckDto(result) };
    },
    async ({ session }) => {
      const row = await owned(db, 'personal_decks', ownerKey, deckId, session);
      return deckDto(row);
    },
  );
}

/** @param {Write} write @param {string} name @param {string} path @param {string} resourceId @param {number} expectedVersion */
async function markDeleting(write, name, path, resourceId, expectedVersion) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  return operation(
    write,
    'DELETE',
    path,
    { expectedVersion },
    async ({ session }) => {
      const row = await owned(db, name, ownerKey, resourceId, session);
      if (row.version !== expectedVersion) throw conflict(row.version);
      const result = await collection(db, name).updateOne(
        {
          _id: id(resourceId),
          ownerKey,
          status: 'active',
          version: expectedVersion,
        },
        {
          $set: { status: 'deleting', updatedAt: new Date() },
          $inc: { version: 1 },
        },
        { session },
      );
      if (!result.matchedCount) throw conflict(row.version);
      return {
        resultRef: resourceId,
        value: { id: resourceId, status: 'deleting' },
      };
    },
    async () => ({ id: resourceId, status: 'deleting' }),
  );
}

/** @param {Write} write @param {string} deckId @param {number} expectedVersion */
export async function deleteDeck(write, deckId, expectedVersion) {
  return markDeleting(
    write,
    'personal_decks',
    `/me/decks/${deckId}`,
    deckId,
    expectedVersion,
  );
}

/** @param {string} deckId @param {string} ownerKey */
export async function cleanupDeck(deckId, ownerKey) {
  const db = await connectDatabase();
  while (
    await withTransaction(async (session) => {
      const row = await collection(db, 'personal_decks').findOne(
        { _id: id(deckId), ownerKey, status: 'deleting' },
        { session },
      );
      if (!row) return false;
      const entries = await collection(db, 'deck_entries')
        .find(
          { ownerKey, deckId: id(deckId) },
          { session, projection: { _id: 1 } },
        )
        .limit(100)
        .toArray();
      if (entries.length) {
        await collection(db, 'deck_entries').deleteMany(
          { _id: { $in: entries.map((entry) => entry._id) } },
          { session },
        );
        return true;
      }
      await collection(db, 'personal_decks').deleteOne(
        { _id: id(deckId), ownerKey, status: 'deleting' },
        { session },
      );
      return false;
    })
  ) {
    /* Continue bounded cleanup until the deck is gone. */
  }
}

/** @param {Db} db @param {Identity} identity @param {string} knowledgeId @param {Session} [session] */
async function knowledgeContent(db, identity, knowledgeId, session) {
  const item = await collection(db, 'content_items').findOne(
    {
      _id: id(knowledgeId),
      kind: 'knowledge',
      status: { $in: ['published', 'hidden'] },
    },
    { session },
  );
  if (!item) throw notFound();
  const versions = await collection(db, 'content_versions')
    .find({ contentId: item._id, kind: 'knowledge' }, { session })
    .sort({ revision: -1 })
    .toArray();
  for (const version of versions) {
    if (
      item.status === 'published' &&
      !version._id.equals(item.publishedVersionId)
    )
      continue;
    try {
      await assertKnowledgeSourceAccess(db, {
        identity,
        knowledgeId: item._id,
        knowledgeVersionId: version._id,
        parentItem: item,
        allowAdmin: false,
        session,
      });
      return toKnowledgeItemDto(version);
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'FORBIDDEN'))
        throw error;
    }
  }
  throw notFound();
}

/** @param {Db} db @param {Identity} identity @param {string} key @param {Session} [session] */
async function entryContent(db, identity, key, session) {
  if (key.startsWith('knowledge:'))
    return knowledgeContent(db, identity, key.slice(10), session);
  return manualDto(
    await owned(db, 'manual_cards', identity.actorKey, key.slice(7), session),
  );
}

/** @param {Db} db @param {string} ownerKey @param {string} key @param {Session} session */
async function guardManualEntry(db, ownerKey, key, session) {
  if (!key.startsWith('manual:')) return;
  const result = await collection(db, 'manual_cards').updateOne(
    { _id: id(key.slice(7)), ownerKey, status: 'active' },
    [
      {
        $set: {
          updatedAt: {
            $max: [
              '$$NOW',
              { $add: [{ $ifNull: ['$updatedAt', new Date(0)] }, 1] },
            ],
          },
        },
      },
    ],
    { session },
  );
  if (!result.matchedCount) throw notFound();
}

/** @param {Identity} identity @param {string} deckId @param {Page} page */
export async function listDeckCards(identity, deckId, page) {
  const db = await connectDatabase();
  await owned(db, 'personal_decks', identity.actorKey, deckId);
  const context = JSON.stringify([identity.actorKey, 'deck-cards', deckId]);
  return list(
    db,
    'deck_entries',
    { ownerKey: identity.actorKey, deckId: id(deckId) },
    context,
    page,
    async (row) => ({
      cardKey: row.cardKey,
      content: await entryContent(db, identity, row.cardKey),
    }),
  );
}

/** @param {Write} write @param {string} deckId @param {string} key @param {number} expectedVersion */
export async function addDeckCard(write, deckId, key, expectedVersion) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  const path = `/me/decks/${deckId}/cards/${encodeURIComponent(key)}`;
  return operation(
    write,
    'PUT',
    path,
    { expectedVersion },
    async ({ session }) => {
      const row = await owned(db, 'personal_decks', ownerKey, deckId, session);
      if (row.version !== expectedVersion) throw conflict(row.version);
      await entryContent(db, write.identity, key, session);
      await guardManualEntry(db, ownerKey, key, session);
      const existing = await collection(db, 'deck_entries').findOne(
        { deckId: id(deckId), cardKey: key },
        { session },
      );
      if (existing) return { resultRef: deckId, value: deckDto(row) };
      const next = await collection(db, 'personal_decks').findOneAndUpdate(
        {
          _id: id(deckId),
          ownerKey,
          status: 'active',
          version: expectedVersion,
        },
        { $inc: { version: 1 }, $set: { updatedAt: new Date() } },
        { session, returnDocument: 'after' },
      );
      if (!next) throw conflict(row.version);
      await collection(db, 'deck_entries').insertOne(
        { ownerKey, deckId: id(deckId), cardKey: key, createdAt: new Date() },
        { session },
      );
      return { resultRef: deckId, value: deckDto(next) };
    },
    async ({ session }) => {
      const row = await owned(db, 'personal_decks', ownerKey, deckId, session);
      await entryContent(db, write.identity, key, session);
      return deckDto(row);
    },
  );
}

/** @param {Write} write @param {string} deckId @param {string} key @param {number} expectedVersion */
export async function removeDeckCard(write, deckId, key, expectedVersion) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  const path = `/me/decks/${deckId}/cards/${encodeURIComponent(key)}`;
  return operation(
    write,
    'DELETE',
    path,
    { expectedVersion },
    async ({ session }) => {
      const row = await owned(db, 'personal_decks', ownerKey, deckId, session);
      if (row.version !== expectedVersion) throw conflict(row.version);
      const existing = await collection(db, 'deck_entries').findOne(
        { deckId: id(deckId), cardKey: key },
        { session },
      );
      if (!existing) throw notFound();
      const result = await collection(db, 'personal_decks').updateOne(
        {
          _id: id(deckId),
          ownerKey,
          status: 'active',
          version: expectedVersion,
        },
        { $inc: { version: 1 }, $set: { updatedAt: new Date() } },
        { session },
      );
      if (!result.matchedCount) throw conflict(row.version);
      await collection(db, 'deck_entries').deleteOne(
        { _id: existing._id },
        { session },
      );
      return { resultRef: deckId, value: null };
    },
    async ({ session }) => {
      await owned(db, 'personal_decks', ownerKey, deckId, session);
      return null;
    },
  );
}

/** @param {Identity} identity @param {Page} page */
export async function listManualCards(identity, page) {
  const db = await connectDatabase();
  await reconcileDeleting(
    db,
    'manual_cards',
    identity.actorKey,
    cleanupManualCard,
  );
  return list(
    db,
    'manual_cards',
    { ownerKey: identity.actorKey, status: 'active' },
    JSON.stringify([identity.actorKey, 'manual-cards']),
    page,
    manualDto,
  );
}

/** @param {Identity} identity @param {string} cardId */
export async function readManualCard(identity, cardId) {
  const db = await connectDatabase();
  return manualDto(await owned(db, 'manual_cards', identity.actorKey, cardId));
}

/** @param {Write} write @param {string} front @param {string} back */
export async function createManualCard(write, front, back) {
  const db = await connectDatabase();
  return operation(
    write,
    'POST',
    '/me/manual-cards',
    { front, back },
    async ({ session }) => {
      const now = new Date();
      const row = {
        _id: new ObjectId(),
        ownerKey: write.identity.actorKey,
        front,
        back,
        status: 'active',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await collection(db, 'manual_cards').insertOne(row, { session });
      return { resultRef: String(row._id), value: manualDto(row) };
    },
    async ({ session, receipt }) =>
      manualDto(
        await owned(
          db,
          'manual_cards',
          write.identity.actorKey,
          receipt.resultRef,
          session,
        ),
      ),
  );
}

/** @param {Write} write @param {string} cardId @param {number} expectedVersion @param {{front?: string, back?: string}} changes */
export async function updateManualCard(
  write,
  cardId,
  expectedVersion,
  changes,
) {
  const db = await connectDatabase();
  const ownerKey = write.identity.actorKey;
  return operation(
    write,
    'PATCH',
    `/me/manual-cards/${cardId}`,
    { expectedVersion, ...changes },
    async ({ session }) => {
      const row = await owned(db, 'manual_cards', ownerKey, cardId, session);
      if (row.version !== expectedVersion) throw conflict(row.version);
      const next = await collection(db, 'manual_cards').findOneAndUpdate(
        {
          _id: id(cardId),
          ownerKey,
          status: 'active',
          version: expectedVersion,
        },
        { $set: { ...changes, updatedAt: new Date() }, $inc: { version: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!next) throw conflict(row.version);
      return { resultRef: cardId, value: manualDto(next) };
    },
    async ({ session }) =>
      manualDto(await owned(db, 'manual_cards', ownerKey, cardId, session)),
  );
}

/** @param {Write} write @param {string} cardId @param {number} expectedVersion */
export async function deleteManualCard(write, cardId, expectedVersion) {
  return markDeleting(
    write,
    'manual_cards',
    `/me/manual-cards/${cardId}`,
    cardId,
    expectedVersion,
  );
}

/** @param {string} cardId @param {string} ownerKey */
export async function cleanupManualCard(cardId, ownerKey) {
  const db = await connectDatabase();
  const cardKey = `manual:${cardId}`;
  while (
    await withTransaction(async (session) => {
      const row = await collection(db, 'manual_cards').findOne(
        { _id: id(cardId), ownerKey, status: 'deleting' },
        { session },
      );
      if (!row) return false;
      const entries = await collection(db, 'deck_entries')
        .find({ ownerKey, cardKey }, { session, projection: { deckId: 1 } })
        .limit(100)
        .toArray();
      for (const deckId of new Set(
        entries.map((entry) => String(entry.deckId)),
      )) {
        await collection(db, 'personal_decks').updateOne(
          { _id: id(deckId), ownerKey, status: 'active' },
          { $inc: { version: 1 }, $set: { updatedAt: new Date() } },
          { session },
        );
      }
      if (entries.length) {
        await collection(db, 'deck_entries').deleteMany(
          { _id: { $in: entries.map((entry) => entry._id) } },
          { session },
        );
        return true;
      }
      for (const name of ['card_progress', 'review_logs']) {
        const rows = await collection(db, name)
          .find({ ownerKey, cardKey }, { session, projection: { _id: 1 } })
          .limit(100)
          .toArray();
        if (rows.length) {
          await collection(db, name).deleteMany(
            { _id: { $in: rows.map((item) => item._id) } },
            { session },
          );
          return true;
        }
      }
      const receipts = await collection(db, 'operation_receipts')
        .find(
          {
            actorKey: ownerKey,
            resourceKey: {
              $regex: `^/api/v1/me/decks/[^/]+/cards/manual(?:%3A|:)${cardId}$`,
              $options: 'i',
            },
          },
          { session, projection: { _id: 1 } },
        )
        .limit(100)
        .toArray();
      if (receipts.length) {
        await collection(db, 'operation_receipts').deleteMany(
          { _id: { $in: receipts.map((item) => item._id) } },
          { session },
        );
        return true;
      }
      await collection(db, 'manual_cards').deleteOne(
        { _id: id(cardId), ownerKey, status: 'deleting' },
        { session },
      );
      return false;
    })
  ) {
    /* Each transaction cleans a bounded batch and can be retried. */
  }
}
