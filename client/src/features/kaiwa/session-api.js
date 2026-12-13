import { api } from '../../services/api-client.js';

/** @typedef {{actorKey: string, displayName: string}} SessionMember */
/**
 * @typedef {Object} Session
 * @property {string} id
 * @property {'preparing'|'active'|'reconnecting'|'ended'} status
 * @property {number} version
 * @property {SessionMember[]} members
 * @property {number} activeDurationMs
 * @property {number} selectionRemainingMs
 * @property {boolean} [selectionReminderDue]
 * @property {number} [firstDrawRemainingMs]
 * @property {boolean} [firstDrawExpired]
 * @property {string} [endReason]
 * @property {{state: 'idle'|'granting'|'active'|'revoking', ownerKey?: string}} screenShare
 * @property {string} [reconnectUntil]
 * @property {string} [controllerKey]
 * @property {Array<{slot: number, status: 'faceDown'|'current'|'skipped'|'completed'}>} [slots]
 * @property {{id: string, kind: 'swapRoles'|'skip'|'completeAndNext', cardId: string, proposedBy: string}} [pendingAction]
 * @property {string} [deckVersionId]
 * @property {{id?: string, scenarioVersionId?: string, title: string, titleVietnamese?: string, context: string, contextVietnamese?: string, objective: string, objectiveVietnamese?: string, myRole: string, myRoleVietnamese?: string}} [currentCard]
 */

/** @param {string} id @param {AbortSignal} [signal] */
export async function getSession(id, signal) {
  const response = await api.get(`/sessions/${encodeURIComponent(id)}`, {
    signal,
  });
  return { ...response, data: /** @type {Session} */ (response.data) };
}

/** @param {string} id @param {AbortSignal} [signal] */
export async function getMediaToken(id, signal) {
  const response = await api.post(
    `/sessions/${encodeURIComponent(id)}/media-token`,
    {},
    { signal },
  );
  return {
    ...response,
    data: /** @type {{url: string, token: string, expiresAt: string}} */ (
      response.data
    ),
  };
}

/** @param {string} id @param {string} idempotencyKey */
export async function leaveSession(id, idempotencyKey) {
  const response = await api.post(
    `/sessions/${encodeURIComponent(id)}/leave`,
    {},
    { idempotencyKey },
  );
  return { ...response, data: /** @type {Session} */ (response.data) };
}

/** @param {string} id @param {number} expectedVersion @param {string} idempotencyKey @param {AbortSignal} signal */
export function claimScreenShare(id, expectedVersion, idempotencyKey, signal) {
  return changeScreenShare(
    id,
    'claim',
    { expectedVersion },
    idempotencyKey,
    signal,
  );
}

/** @param {string} id @param {string} idempotencyKey @param {AbortSignal} signal */
export function releaseScreenShare(id, idempotencyKey, signal) {
  return changeScreenShare(id, 'release', {}, idempotencyKey, signal);
}

/** @param {string} id @param {'claim'|'release'} action @param {{expectedVersion?: number}} body @param {string} idempotencyKey @param {AbortSignal} signal */
async function changeScreenShare(id, action, body, idempotencyKey, signal) {
  const response = await api.post(
    `/sessions/${encodeURIComponent(id)}/screen-share/${action}`,
    body,
    { idempotencyKey, signal },
  );
  return {
    ...response,
    data: /** @type {{session: Session}} */ (response.data).session,
  };
}
