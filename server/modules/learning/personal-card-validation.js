import { createValidationError } from '../../middleware/http-error.js';
import { parsePageLimit } from '../content/content-service.js';
import { validateObjectId } from '../invitations/invitation-validation.js';

/** @param {string} path */
function invalid(path) {
  return createValidationError([
    { path, code: 'INVALID_FIELD', message: 'Giá trị không hợp lệ.' },
  ]);
}

/** @param {unknown} value @param {string[]} allowed @param {string} [path] @returns {Record<string, any>} */
export function fields(value, allowed, path = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid(path);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) throw invalid(unknown);
  return value;
}

/** @param {unknown} value @param {string} path @param {number} max @param {boolean} [trim] */
export function textField(value, path, max, trim = true) {
  if (typeof value !== 'string') throw invalid(path);
  const result = trim ? value.trim() : value;
  if (!result.trim() || [...result].length > max) throw invalid(path);
  return result;
}

/** @param {unknown} value @param {boolean} [query] @returns {number} */
export function version(value, query = false) {
  const parsed =
    query && typeof value === 'string' && /^(0|[1-9]\d*)$/u.test(value)
      ? Number(value)
      : value;
  if (typeof parsed !== 'number' || !Number.isSafeInteger(parsed) || parsed < 0)
    throw invalid('expectedVersion');
  return /** @type {number} */ (parsed);
}

/** @param {Record<string, any>} query */
export function page(query) {
  fields(query, ['limit', 'cursor'], 'query');
  if (
    query.cursor !== undefined &&
    (typeof query.cursor !== 'string' || query.cursor.length > 512)
  )
    throw invalid('cursor');
  return { size: parsePageLimit(query.limit), cursor: query.cursor };
}

/** @param {unknown} value */
export function cardKey(value) {
  if (
    typeof value !== 'string' ||
    !/^(knowledge|manual):[a-f0-9]{24}$/u.test(value)
  )
    throw invalid('cardKey');
  return value;
}

export { validateObjectId };
