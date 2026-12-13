import { api } from '../../services/api-client.js';
import { getIdentityEpoch } from '../../services/cache.js';

/** @typedef {{id:string, version:number, status:string, displayName?:string,email?:string,reason?:string,description?:string,resolution?:string,reporterKey?:string,reportedKey?:string,sessionId?:string,createdAt?:string,handledAt?:string,handledBy?:string}} AdminRecord */

/** @param {string} path @param {AbortSignal} signal */
export async function readAdmin(path, signal) {
  const epoch = getIdentityEpoch();
  const result = await api.get(path, { signal }).catch((error) => {
    if (signal.aborted || epoch !== getIdentityEpoch())
      throw new DOMException('Danh tính đã thay đổi.', 'AbortError');
    throw error;
  });
  if (signal.aborted || result.epoch !== getIdentityEpoch())
    throw new DOMException('Danh tính đã thay đổi.', 'AbortError');
  return result.data;
}

export const counters = {
  registeredAccounts: 'Tài khoản đã đăng ký',
  startedSessions: 'Phiên đã bắt đầu',
  reviewCount: 'Lượt ôn tập',
  submittedQuizCount: 'Bài quiz đã nộp',
};
/** @param {AbortSignal} signal */
export async function readStatistics(signal) {
  const values = /** @type {Record<string,number>} */ (
    await readAdmin('/admin/statistics', signal)
  );
  if (
    !values ||
    Object.keys(counters).some(
      (key) => !Number.isSafeInteger(values[key]) || values[key] < 0,
    )
  )
    throw new Error('Dữ liệu thống kê không hợp lệ.');
  return values;
}
