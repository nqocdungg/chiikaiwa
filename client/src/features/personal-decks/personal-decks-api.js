import { api } from '../../services/api-client.js';
import {
  ensureLibraryIdentity,
  libraryPath,
  readLibrary,
} from '../library/library-api.js';

/** @typedef {{id: string, name: string, version: number, createdAt: string}} Deck */
/** @typedef {{id: string, cardKey: string, front: string, back: string, version: number}} ManualCard */
/** @typedef {{cardKey: string, content: import('../library/library-api.js').Knowledge | ManualCard}} DeckCard */
/** @typedef {{idempotencyKey: string, signal: AbortSignal}} WriteOptions */
/** @template T @typedef {import('../library/library-api.js').Page<T>} Page */

/** @template T @param {string} path @param {AbortSignal} signal @returns {Promise<Page<T>>} */
function readPage(path, signal) {
  return /** @type {Promise<Page<T>>} */ (readLibrary(path, signal));
}

/** @param {string|null} cursor @param {AbortSignal} signal @returns {Promise<Page<Deck>>} */
export function readDeckPage(cursor, signal) {
  return readPage(libraryPath('/me/decks', { cursor }), signal);
}

/** @param {string|null} cursor @param {AbortSignal} signal @returns {Promise<Page<ManualCard>>} */
export function readManualCardPage(cursor, signal) {
  return readPage(libraryPath('/me/manual-cards', { cursor }), signal);
}

/** @param {string} id @param {AbortSignal} signal @returns {Promise<ManualCard>} */
export function readManualCardById(id, signal) {
  return readLibrary(`/me/manual-cards/${encodeURIComponent(id)}`, signal);
}

/** @param {string} deckId @param {string|null} cursor @param {AbortSignal} signal */
export function readDeckCardPage(deckId, cursor, signal) {
  return /** @type {Promise<Page<DeckCard>>} */ (
    readPage(
      libraryPath(`/me/decks/${encodeURIComponent(deckId)}/cards`, { cursor }),
      signal,
    )
  );
}

/** @param {string} id @param {AbortSignal} signal */
export async function readDeckById(id, signal) {
  let cursor = null;
  do {
    const page = await readDeckPage(cursor, signal);
    const deck = page.items.find((item) => item.id === id);
    if (deck) return deck;
    cursor = page.nextCursor ?? null;
  } while (cursor);
  return null;
}

/** @template T @param {'post'|'patch'|'put'|'delete'} method @param {string} path @param {unknown} body @param {WriteOptions} options @returns {Promise<T>} */
async function write(method, path, body, options) {
  const response =
    method === 'delete'
      ? await api.delete(path, options)
      : await api[method](path, body, options);
  ensureLibraryIdentity(response.epoch);
  return /** @type {T} */ (response.data);
}

/** @param {string} name @param {WriteOptions} options */
export function createDeck(name, options) {
  return /** @type {Promise<Deck>} */ (
    write('post', '/me/decks', { name }, options)
  );
}

/** @param {Deck} deck @param {string} name @param {WriteOptions} options */
export function renameDeck(deck, name, options) {
  return /** @type {Promise<Deck>} */ (
    write(
      'patch',
      `/me/decks/${encodeURIComponent(deck.id)}`,
      { expectedVersion: deck.version, name },
      options,
    )
  );
}

/** @param {Deck} deck @param {WriteOptions} options */
export function deleteDeck(deck, options) {
  return /** @type {Promise<{id: string, status: 'deleting'}>} */ (
    write(
      'delete',
      libraryPath(`/me/decks/${encodeURIComponent(deck.id)}`, {
        expectedVersion: String(deck.version),
      }),
      undefined,
      options,
    )
  );
}

/** @param {Deck} deck @param {string} cardKey @param {WriteOptions} options */
export function addDeckCard(deck, cardKey, options) {
  return /** @type {Promise<Deck>} */ (
    write(
      'put',
      `/me/decks/${encodeURIComponent(deck.id)}/cards/${encodeURIComponent(cardKey)}`,
      { expectedVersion: deck.version },
      options,
    )
  );
}

/** @param {Deck} deck @param {string} cardKey @param {WriteOptions} options */
export function removeDeckCard(deck, cardKey, options) {
  return /** @type {Promise<void>} */ (
    write(
      'delete',
      libraryPath(
        `/me/decks/${encodeURIComponent(deck.id)}/cards/${encodeURIComponent(cardKey)}`,
        { expectedVersion: String(deck.version) },
      ),
      undefined,
      options,
    )
  );
}

/** @param {{front: string, back: string}} card @param {WriteOptions} options */
export function createManualCard(card, options) {
  return /** @type {Promise<ManualCard>} */ (
    write('post', '/me/manual-cards', card, options)
  );
}

/** @param {ManualCard} card @param {{front: string, back: string}} content @param {WriteOptions} options */
export function editManualCard(card, content, options) {
  return /** @type {Promise<ManualCard>} */ (
    write(
      'patch',
      `/me/manual-cards/${encodeURIComponent(card.id)}`,
      { expectedVersion: card.version, ...content },
      options,
    )
  );
}

/** @param {ManualCard} card @param {WriteOptions} options */
export function deleteManualCard(card, options) {
  return /** @type {Promise<{id: string, status: 'deleting'}>} */ (
    write(
      'delete',
      libraryPath(`/me/manual-cards/${encodeURIComponent(card.id)}`, {
        expectedVersion: String(card.version),
      }),
      undefined,
      options,
    )
  );
}
