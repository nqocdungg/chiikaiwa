import { api } from '../../services/api-client.js';
import { getIdentityEpoch } from '../../services/cache.js';

/** @typedef {{ actorKey: string, displayName?: string, profile?: {level?: string} }} HistoryMember */
/** @typedef {{ id: string, status: string, members: HistoryMember[], startedAt: string, endedAt?: string, endReason?: string, activeDurationMs: number, deckVersionId?: string }} HistorySession */
/** @typedef {{ id: string, deckVersionId: string, sourceSessionId?: string, status: string, total: number, score?: number, createdAt: string, submittedAt?: string }} HistoryQuiz */
/** @template T @typedef {{ items: T[], nextCursor: string|null, totalCount?: number }} HistoryPage */

/** @template T @param {string} path @param {AbortSignal} signal @returns {Promise<HistoryPage<T>>} */
async function readPage(path, signal) {
  const response = await api.get(path, { signal });
  if (response.epoch !== getIdentityEpoch()) {
    throw new DOMException('Danh tính đã thay đổi.', 'AbortError');
  }
  return /** @type {HistoryPage<T>} */ (response.data);
}

/** @param {string|null} cursor @param {AbortSignal} signal */
export function readSessionHistory(cursor, signal) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return /** @type {Promise<HistoryPage<HistorySession>>} */ (
    readPage('/me/sessions' + query, signal)
  );
}

/** @param {string|null} cursor @param {AbortSignal} signal */
export function readQuizHistory(cursor, signal) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return /** @type {Promise<HistoryPage<HistoryQuiz>>} */ (
    readPage('/me/quizzes' + query, signal)
  );
}
