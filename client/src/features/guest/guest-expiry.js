import { normalizeApiPath } from '../../services/api-client.js';
import { ApiError } from '../../services/errors.js';

export const GUEST_TRIAL_MARKER_KEY = 'ck-guest-trial-active';
const QUIZ_CREATE_KEY_PREFIX = 'ck-quiz-create:';

const PUBLIC_OR_AUTH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/logout',
  '/auth/me',
  '/auth/csrf',
  '/auth/password-reset-requests',
  '/auth/password-resets',
  '/catalogs',
  '/health',
  '/guest-trials',
]);

/**
 * Records a non-sensitive flag indicating the current browser tab holds a guest trial identity,
 * so a 401 after backend guest record deletion can still transition cleanly to SC-20 on reload.
 */
export function markGuestTrialActive() {
  try {
    window.sessionStorage.setItem(GUEST_TRIAL_MARKER_KEY, '1');
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

/**
 * Clears the non-sensitive guest trial flag from sessionStorage.
 */
export function clearGuestTrialMarker() {
  try {
    window.sessionStorage.removeItem(GUEST_TRIAL_MARKER_KEY);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

/**
 * @returns {boolean}
 */
export function hasGuestTrialMarker() {
  try {
    return window.sessionStorage.getItem(GUEST_TRIAL_MARKER_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Removes temporary guest/browser draft keys (such as quiz create idempotency keys)
 * when private cache is wiped or guest access expires.
 */
export function clearGuestBrowserDrafts() {
  try {
    const keys = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(QUIZ_CREATE_KEY_PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

/**
 * @param {string} path
 * @returns {boolean}
 */
export function isPublicOrAuthPath(path) {
  return PUBLIC_OR_AUTH_PATHS.has(normalizeApiPath(path));
}

/**
 * Determines whether an error represents guest expiration (410 GUEST_EXPIRED, or 401 while in guest mode),
 * explicitly excluding 410 RESOURCE_DELETING and 401 INVALID_CREDENTIALS.
 *
 * @param {unknown} error
 * @param {string | null | undefined} currentKind
 * @returns {boolean}
 */
export function isGuestExpiryError(error, currentKind) {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const errObj = /** @type {{ status?: number, code?: string }} */ (error);
  const code = errObj.code;
  const status = errObj.status;

  if (code === 'RESOURCE_DELETING' || code === 'INVALID_CREDENTIALS') {
    return false;
  }

  if (error instanceof ApiError) {
    if (error.isGuestExpired()) {
      return true;
    }
  } else if (code === 'GUEST_EXPIRED') {
    return true;
  }

  if (
    currentKind === 'guest' &&
    (status === 401 || code === 'AUTH_REQUIRED' || code === 'SESSION_EXPIRED')
  ) {
    return true;
  }

  return false;
}

/**
 * Determines whether an error represents missing/expired credentials (401 excluding INVALID_CREDENTIALS).
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isCredentialInvalidError(error) {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const errObj = /** @type {{ status?: number, code?: string }} */ (error);
  if (errObj.code === 'INVALID_CREDENTIALS') {
    return false;
  }
  if (error instanceof ApiError) {
    return error.isCredentialInvalid();
  }
  return (
    errObj.status === 401 ||
    errObj.code === 'AUTH_REQUIRED' ||
    errObj.code === 'SESSION_EXPIRED'
  );
}
