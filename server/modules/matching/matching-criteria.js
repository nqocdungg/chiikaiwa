import {
  LEVEL_CODES,
  DURATION_CODES,
  COUNTRY_CODES,
  AGE_GROUP_CODES,
  GENDER_CODES,
} from '../identity/catalogs.js';
import { createValidationError } from '../../middleware/http-error.js';

const filterCodes = new Map([
  ['countryCode', COUNTRY_CODES],
  ['ageGroup', AGE_GROUP_CODES],
  ['gender', GENDER_CODES],
]);
/** @param {any} body */
export function validateCriteria(body) {
  /** @type {import("../../middleware/http-error.js").FieldErrorItem[]} */
  const fields = [];
  /** @param {string} path */
  function invalid(path) {
    fields.push({
      path,
      code: 'INVALID_VALUE',
      message: 'Giá trị không hợp lệ.',
    });
  }
  if (!LEVEL_CODES.has(body?.level)) invalid('level');
  if (!DURATION_CODES.has(body?.desiredMinutes)) invalid('desiredMinutes');
  if (typeof body?.allowAdjacent !== 'boolean') invalid('allowAdjacent');
  for (const key of Object.keys(body ?? {}))
    if (!['level', 'desiredMinutes', 'allowAdjacent', 'filters'].includes(key))
      invalid(key);
  if (body?.filters !== undefined) {
    if (
      !body.filters ||
      typeof body.filters !== 'object' ||
      Array.isArray(body.filters)
    )
      invalid('filters');
    else
      for (const [key, value] of Object.entries(body.filters))
        if (!filterCodes.get(key)?.has(/** @type {string} */ (value)))
          invalid('filters.' + key);
  }
  if (fields.length) throw createValidationError(fields);
  return body;
}
/** @param {any} search @param {any} partner */
function allows(search, partner) {
  return Object.entries(search.filters ?? {}).every(
    ([key, value]) => partner.profileSnapshot?.[key] === value,
  );
}
/** @param {any} a @param {any} b */
export function rankCandidate(a, b) {
  const gap = Math.abs(Number(a.level.slice(1)) - Number(b.level.slice(1)));
  if (
    (gap && !(gap === 1 && a.allowAdjacent && b.allowAdjacent)) ||
    !allows(a, b) ||
    !allows(b, a)
  )
    return null;
  const mine = a.profileSnapshot ?? {},
    other = b.profileSnapshot ?? {};
  return [
    gap,
    Math.abs(a.desiredMinutes - b.desiredMinutes),
    -Number(Boolean(mine.goal && mine.goal === other.goal)),
    -(mine.interests ?? []).filter(
      /** @param {string} interest */ (interest) =>
        other.interests?.includes(interest),
    ).length,
    -Number(
      Boolean(
        mine.nativeLanguageCode &&
        mine.nativeLanguageCode === other.nativeLanguageCode,
      ),
    ),
    Number(b.queuedAt),
  ];
}
/** @param {number[]} a @param {number[]} b */
export function compareRank(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
