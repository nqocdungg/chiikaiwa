import { randomUUID } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  addDeckCard,
  cleanupDeck,
  cleanupManualCard,
  createDeck,
  createManualCard,
  deleteDeck,
  deleteManualCard,
  listDeckCards,
  readManualCard,
  removeDeckCard,
} from '../../server/modules/learning/personal-card-service.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../../server/persistence/database.js';
import { up as applyIndexes } from '../../server/persistence/migrations/20261103000100-add-design-indexes.js';

const { ObjectId } = mongoose.Types;
const ownerA = `user:${new ObjectId()}`;
const ownerB = `user:${new ObjectId()}`;
/** @param {string} actorKey */
const identity = (actorKey) => {
  const userId = new ObjectId(actorKey.slice(5));
  return {
    kind: /** @type {const} */ ('user'),
    role: /** @type {const} */ ('learner'),
    actorKey,
    userId,
    sessionId: new ObjectId(),
    user: { _id: userId },
  };
};
const write = (actorKey = ownerA) => {
  const current = identity(actorKey);
  return {
    identity: current,
    getIdentity: async () => current,
    operationId: randomUUID(),
  };
};
const emptyPage = { size: 20 };

/** @type {MongoMemoryReplSet} */
let replicaSet;
/** @type {import('mongoose').mongo.Db} */
let db;

beforeAll(async () => {
  replicaSet = await MongoMemoryReplSet.create({
    binary: { version: '8.2.7' },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  vi.stubEnv('MONGODB_URI', replicaSet.getUri());
  vi.stubEnv('MONGODB_DB_NAME', 'chiikaiwa_personal_cards_test');
  db = await connectDatabase();
  await applyIndexes(db);
});

afterAll(async () => {
  await disconnectDatabase();
  await replicaSet?.stop();
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  for (const name of [
    'personal_decks',
    'deck_entries',
    'manual_cards',
    'card_progress',
    'review_logs',
    'operation_receipts',
    'daily_statistics',
  ])
    await db.collection(name).deleteMany({});
});

it('shares one manual card across decks and preserves progress when a deck is removed', async () => {
  const card = await createManualCard(write(), '日本語', 'Tiếng Nhật');
  const first = await createDeck(write(), 'Bộ một');
  const second = await createDeck(write(), 'Bộ hai');
  const firstAdded = await addDeckCard(
    write(),
    first.id,
    card.cardKey,
    first.version,
  );
  const secondAdded = await addDeckCard(
    write(),
    second.id,
    card.cardKey,
    second.version,
  );
  const duplicate = await addDeckCard(
    write(),
    first.id,
    card.cardKey,
    firstAdded.version,
  );
  expect(duplicate.version).toBe(firstAdded.version);
  expect(
    await db
      .collection('deck_entries')
      .countDocuments({ cardKey: card.cardKey }),
  ).toBe(2);
  await db
    .collection('card_progress')
    .insertOne({ ownerKey: ownerA, cardKey: card.cardKey, version: 1 });
  await deleteDeck(write(), first.id, firstAdded.version);
  await expect(
    listDeckCards(identity(ownerA), first.id, emptyPage),
  ).rejects.toMatchObject({ code: 'RESOURCE_DELETING' });
  await cleanupDeck(first.id, ownerA);
  await cleanupDeck(first.id, ownerA);
  expect(
    await db
      .collection('deck_entries')
      .countDocuments({ cardKey: card.cardKey }),
  ).toBe(1);
  expect(
    await db
      .collection('card_progress')
      .countDocuments({ ownerKey: ownerA, cardKey: card.cardKey }),
  ).toBe(1);
  expect(
    (await listDeckCards(identity(ownerA), second.id, emptyPage)).items,
  ).toHaveLength(1);
  expect(secondAdded.version).toBe(second.version + 1);
  await expect(
    removeDeckCard(write(ownerB), second.id, card.cardKey, secondAdded.version),
  ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
});

it('blocks writes while deleting a manual card and retries bounded cleanup without changing aggregate reviews', async () => {
  const creation = write();
  const card = await createManualCard(creation, 'Front', 'Back');
  await expect(readManualCard(identity(ownerB), card.id)).rejects.toMatchObject(
    { code: 'RESOURCE_NOT_FOUND' },
  );
  const deck = await createDeck(write(), 'Bộ');
  const added = await addDeckCard(write(), deck.id, card.cardKey, deck.version);
  await db
    .collection('card_progress')
    .insertOne({ ownerKey: ownerA, cardKey: card.cardKey, version: 1 });
  await db.collection('review_logs').insertOne({
    ownerKey: ownerA,
    cardKey: card.cardKey,
    operationId: randomUUID(),
  });
  await db
    .collection('daily_statistics')
    .insertOne({ date: '2026-01-01', reviewCount: 7 });
  await deleteManualCard(write(), card.id, card.version);
  await expect(readManualCard(identity(ownerA), card.id)).rejects.toMatchObject(
    { code: 'RESOURCE_DELETING' },
  );
  await expect(
    addDeckCard(write(), deck.id, card.cardKey, added.version),
  ).rejects.toMatchObject({ code: 'RESOURCE_DELETING' });
  await cleanupManualCard(card.id, ownerA);
  await cleanupManualCard(card.id, ownerA);
  expect(
    await db
      .collection('deck_entries')
      .countDocuments({ cardKey: card.cardKey }),
  ).toBe(0);
  expect(
    await db
      .collection('card_progress')
      .countDocuments({ cardKey: card.cardKey }),
  ).toBe(0);
  expect(
    await db
      .collection('review_logs')
      .countDocuments({ cardKey: card.cardKey }),
  ).toBe(0);
  expect(
    await db.collection('daily_statistics').findOne({ date: '2026-01-01' }),
  ).toMatchObject({ reviewCount: 7 });
  await expect(readManualCard(identity(ownerA), card.id)).rejects.toMatchObject(
    { code: 'RESOURCE_NOT_FOUND' },
  );
  await expect(
    createManualCard(creation, 'Front', 'Back'),
  ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  expect(
    await db.collection('manual_cards').countDocuments({ ownerKey: ownerA }),
  ).toBe(0);
});
