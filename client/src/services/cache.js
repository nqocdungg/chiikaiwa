/**
 * In-memory private cache manager with identity epoch isolation.
 * Guarantees that private cache is completely cleared when identity changes,
 * and stale in-flight requests from a previous identity cannot restore private state.
 */

let currentEpoch = 0;
/** @type {string | null} */
let currentActorKey = null;
/** @type {Map<string, unknown>} */
const privateCache = new Map();
/** @type {Map<string, {page: unknown, expiresAt: number}>} */
const pages = new Map();

/** @template T @param {string} key @returns {T | undefined} */
export function getCachedPage(key) {
  const entry = pages.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return /** @type {T} */ (entry.page);
  }
}

/** @param {string} key */
export function pageWriter(key) {
  if (!key || !currentActorKey) return () => {};
  if (key.startsWith('topic:') && !pages.has(key)) {
    const details = [...pages.keys()].filter((name) =>
      name.startsWith('topic:'),
    );
    if (details.length >= 20) pages.delete(details[0]);
  }
  if (key.startsWith('summary:') && !pages.has(key)) {
    const summaries = [...pages.keys()].filter((name) =>
      name.startsWith('summary:'),
    );
    if (summaries.length >= 5) pages.delete(summaries[0]);
  }
  // Deleting a slot also invalidates requests that started before the write.
  const slot = pages.get(key) ?? { page: undefined, expiresAt: 0 };
  pages.set(key, slot);
  return (/** @type {unknown} */ page) => {
    if (pages.get(key) !== slot) return;
    const ttlMinutes = key.startsWith('summary:')
      ? 1
      : key.startsWith('topics:')
        ? 10
        : 3;
    slot.page = page;
    slot.expiresAt = Date.now() + ttlMinutes * 60_000;
  };
}

export function invalidateSessionHistory() {
  pages.delete('history:sessions');
}

/** @param {string} [path] */
export function invalidatePages(path) {
  if (!path) return pages.clear();
  const route = new URL(path, 'http://localhost').pathname.replace(
    /^\/api\/v1/u,
    '',
  );
  const [, resource, name, action] = route.split('/');
  if (resource === 'sessions') pages.delete('summary:' + name);
  if (
    resource === 'quizzes' ||
    (resource === 'me' &&
      ['saved-items', 'blocks', 'profile'].includes(name)) ||
    resource === 'reports'
  ) {
    for (const key of pages.keys()) {
      if (key.startsWith('summary:')) pages.delete(key);
    }
  }
  if (resource === 'me') {
    if (name === 'saved-items') {
      pages.delete('saved');
      pages.delete('saved:all');
    }
    if (name === 'manual-cards') pages.delete('manuals');
    if (name === 'decks' || name === 'manual-cards') pages.delete('decks');
  }
  if (resource === 'quizzes') pages.delete('history:quizzes');
  if (
    resource === 'sessions' &&
    !['note', 'self-assessment'].includes(action)
  ) {
    invalidateSessionHistory();
  }
  if (resource === 'admin' || resource === 'auth') pages.clear();
}
/** @type {Set<() => void>} */
const listeners = new Set();

/**
 * Returns the current identity epoch.
 * Used by async requests to verify identity hasn't changed before updating state/cache.
 * @returns {number}
 */
export function getIdentityEpoch() {
  return currentEpoch;
}

/**
 * Returns the current actor key associated with the private cache.
 * @returns {string | null}
 */
export function getCurrentActorKey() {
  return currentActorKey;
}

/**
 * Updates the current actor key and invalidates private cache if identity changed.
 * @param {string | null} nextActorKey
 */
export function setIdentityKey(nextActorKey) {
  if (currentActorKey !== nextActorKey) {
    currentActorKey = nextActorKey;
    clearPrivateCache();
  }
}

/**
 * Retrieves a value from the private in-memory cache.
 * @template T
 * @param {string} key
 * @returns {T | undefined}
 */
export function getPrivateCache(key) {
  return /** @type {T | undefined} */ (privateCache.get(key));
}

/**
 * Stores a value in the private in-memory cache, verifying that the request epoch matches current epoch.
 * @param {string} key
 * @param {unknown} value
 * @param {number} [epoch] Optional request epoch. If passed and doesn't match current, write is discarded.
 * @returns {boolean} True if stored, false if discarded due to epoch mismatch.
 */
export function setPrivateCache(key, value, epoch) {
  if (epoch !== undefined && epoch !== currentEpoch) {
    return false;
  }
  privateCache.set(key, value);
  return true;
}

/**
 * Clears all private in-memory cache and increments identity epoch.
 */
export function clearPrivateCache() {
  currentEpoch += 1;
  privateCache.clear();
  invalidatePages();
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener error to guarantee complete cache wipe
    }
  }
}

/**
 * Subscribes to private cache wipe events.
 * @param {() => void} listener
 * @returns {() => void} Unsubscribe function
 */
export function onClearPrivateCache(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
