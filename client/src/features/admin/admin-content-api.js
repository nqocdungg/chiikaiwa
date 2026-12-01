import { api } from '../../services/api-client.js';
import { getIdentityEpoch } from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';

export const ADMIN_CONTENT_PAGE_LIMIT = 20;

export const CONTENT_KINDS = /** @type {const} */ ([
  'deck',
  'scenario',
  'knowledge',
  'question',
]);

export const CONTENT_STATUSES = /** @type {const} */ ([
  'draft',
  'published',
  'hidden',
]);

export const CONTENT_LEVELS = /** @type {const} */ ([
  'N5',
  'N4',
  'N3',
  'N2',
  'N1',
]);

export const KNOWLEDGE_TYPES = /** @type {const} */ (['vocabulary', 'grammar']);

export const QUESTION_TYPES = /** @type {const} */ ([
  'multipleChoice',
  'shortAnswer',
]);

/** @type {Record<string, string>} */
export const KIND_LABELS = {
  deck: 'Bộ chủ đề',
  scenario: 'Tình huống',
  knowledge: 'Kiến thức',
  question: 'Câu hỏi quiz',
};

/** @type {Record<string, string>} */
export const STATUS_LABELS = {
  draft: 'Nháp',
  published: 'Đã xuất bản',
  hidden: 'Đã ẩn',
};

/** @type {Record<string, 'neutral' | 'success' | 'warning'>} */
export const STATUS_TONES = {
  draft: 'neutral',
  published: 'success',
  hidden: 'warning',
};

/** @type {Record<string, string>} */
export const KNOWLEDGE_TYPE_LABELS = {
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
};

/** @type {Record<string, string>} */
export const QUESTION_TYPE_LABELS = {
  multipleChoice: 'Trắc nghiệm',
  shortAnswer: 'Điền ngắn',
};

/** @typedef {'deck' | 'scenario' | 'knowledge' | 'question'} ContentKind */
/** @typedef {'draft' | 'published' | 'hidden'} ContentStatus */
/** @typedef {'N5' | 'N4' | 'N3' | 'N2' | 'N1'} ContentLevel */

/**
 * @typedef {Object} ContentItem
 * @property {string} id
 * @property {ContentKind} kind
 * @property {ContentStatus} status
 * @property {number} latestRevision
 * @property {number} version
 * @property {string | null} publishedVersionId
 * @property {Record<string, any>} [draftPayload]
 * @property {Record<string, any>} [publishedPayload]
 * @property {ContentLevel} [level]
 * @property {string} [title]
 * @property {string} [createdAt]
 * @property {string} [updatedAt]
 */

/**
 * @typedef {Object} ContentPage
 * @property {ContentItem[]} items
 * @property {string | null} nextCursor
 */

/** @param {number} epoch */
function ensureAdminEpoch(epoch) {
  if (epoch !== getIdentityEpoch()) {
    throw new DOMException('Danh tính đã thay đổi.', 'AbortError');
  }
}

/**
 * Builds query URL without sending empty/undefined parameters (07 §1).
 *
 * @param {string} path
 * @param {Record<string, string | number | null | undefined>} params
 */
export function buildAdminContentPath(path, params) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== '') {
      query.set(key, String(value));
    }
  }
  return query.size > 0 ? `${path}?${query}` : path;
}

/**
 * Fetches paginated admin content items via GET /api/v1/admin/content (07 §10).
 *
 * @param {{
 *   kind?: string,
 *   status?: string,
 *   level?: string,
 *   limit?: number,
 *   cursor?: string | null,
 *   signal?: AbortSignal,
 * }} [params]
 * @returns {Promise<{ data: ContentPage, epoch: number }>}
 */
export async function listAdminContent({
  kind,
  status,
  level,
  limit = ADMIN_CONTENT_PAGE_LIMIT,
  cursor,
  signal,
} = {}) {
  const effectiveLevel = !kind || kind === 'deck' ? level : undefined;
  const path = buildAdminContentPath('/admin/content', {
    kind,
    status,
    level: effectiveLevel,
    limit,
    cursor,
  });
  const response = await api.get(path, { signal });
  ensureAdminEpoch(response.epoch);
  const raw = /** @type {ContentPage} */ (response.data);
  return {
    data: {
      items: Array.isArray(raw?.items) ? raw.items : [],
      nextCursor: raw?.nextCursor ?? null,
    },
    epoch: response.epoch,
  };
}

/**
 * Fetches a single admin content item via GET /api/v1/admin/content/:id (07 §10).
 *
 * @param {string} id
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ data: ContentItem, epoch: number }>}
 */
export async function getAdminContentDetail(id, { signal } = {}) {
  const response = await api.get(`/admin/content/${encodeURIComponent(id)}`, {
    signal,
  });
  ensureAdminEpoch(response.epoch);
  return {
    data: /** @type {ContentItem} */ (response.data),
    epoch: response.epoch,
  };
}

/**
 * Creates a new draft content item via POST /api/v1/admin/content (07 §10).
 *
 * @param {{ kind: ContentKind, draftPayload: Record<string, any> }} body
 * @param {{ idempotencyKey?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ data: ContentItem, epoch: number, idempotencyKey: string | null }>}
 */
export async function createAdminDraft(body, { idempotencyKey, signal } = {}) {
  const response = await api.post('/admin/content', body, {
    idempotencyKey,
    signal,
  });
  ensureAdminEpoch(response.epoch);
  return {
    data: /** @type {ContentItem} */ (response.data),
    epoch: response.epoch,
    idempotencyKey: response.idempotencyKey ?? idempotencyKey ?? null,
  };
}

/**
 * Replaces draftPayload via PATCH /api/v1/admin/content/:id with CAS expectedVersion (07 §10).
 *
 * @param {string} id
 * @param {{ expectedVersion: number, draftPayload: Record<string, any> }} body
 * @param {{ idempotencyKey?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ data: ContentItem, epoch: number, idempotencyKey: string | null }>}
 */
export async function updateAdminDraft(
  id,
  body,
  { idempotencyKey, signal } = {},
) {
  const response = await api.patch(
    `/admin/content/${encodeURIComponent(id)}`,
    body,
    { idempotencyKey, signal },
  );
  ensureAdminEpoch(response.epoch);
  return {
    data: /** @type {ContentItem} */ (response.data),
    epoch: response.epoch,
    idempotencyKey: response.idempotencyKey ?? idempotencyKey ?? null,
  };
}

/**
 * Publishes an immutable revision via POST /api/v1/admin/content/:id/publish (07 §10).
 *
 * @param {string} id
 * @param {{ expectedVersion: number }} body
 * @param {{ idempotencyKey?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ data: ContentItem, epoch: number, idempotencyKey: string | null }>}
 */
export async function publishAdminContent(
  id,
  body,
  { idempotencyKey, signal } = {},
) {
  const response = await api.post(
    `/admin/content/${encodeURIComponent(id)}/publish`,
    body,
    { idempotencyKey, signal },
  );
  ensureAdminEpoch(response.epoch);
  return {
    data: /** @type {ContentItem} */ (response.data),
    epoch: response.epoch,
    idempotencyKey: response.idempotencyKey ?? idempotencyKey ?? null,
  };
}

/**
 * Hides published content while preserving historical publishedVersionId via POST /api/v1/admin/content/:id/hide (07 §10).
 *
 * @param {string} id
 * @param {{ expectedVersion: number }} body
 * @param {{ idempotencyKey?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ data: ContentItem, epoch: number, idempotencyKey: string | null }>}
 */
export async function hideAdminContent(
  id,
  body,
  { idempotencyKey, signal } = {},
) {
  const response = await api.post(
    `/admin/content/${encodeURIComponent(id)}/hide`,
    body,
    { idempotencyKey, signal },
  );
  ensureAdminEpoch(response.epoch);
  return {
    data: /** @type {ContentItem} */ (response.data),
    epoch: response.epoch,
    idempotencyKey: response.idempotencyKey ?? idempotencyKey ?? null,
  };
}

/**
 * Loads all pages for a child content kind to populate reference selection options.
 * Keeps items that already have a publishedVersionId (`published` or `hidden`).
 *
 * @param {ContentKind} kind
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<ContentItem[]>}
 */
export async function collectPublishableReferences(kind, { signal } = {}) {
  /** @type {Map<string, ContentItem>} */
  const byId = new Map();
  /** @type {Set<string>} */
  const seenCursors = new Set();
  /** @type {string | null} */
  let cursor = null;

  do {
    signal?.throwIfAborted();
    if (cursor) {
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
    }
    const res = await listAdminContent({
      kind,
      limit: 50,
      cursor,
      signal,
    });
    for (const item of res.data.items) {
      if (item && item.publishedVersionId && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    cursor = res.data.nextCursor;
  } while (cursor);

  return [...byId.values()];
}

/**
 * Extracts a concise human-readable label from a ContentItem for lists and pickers.
 *
 * @param {Partial<ContentItem> | null | undefined} item
 * @returns {string}
 */
export function resolveContentTitle(item) {
  if (!item) return 'Học liệu chưa có tiêu đề';
  const payload = item.draftPayload ?? {};
  if (typeof item.title === 'string' && item.title.trim()) {
    return item.title.trim();
  }
  if (typeof payload.title === 'string' && payload.title.trim()) {
    return payload.title.trim();
  }
  if (typeof payload.expression === 'string' && payload.expression.trim()) {
    return payload.expression.trim();
  }
  if (typeof payload.prompt === 'string' && payload.prompt.trim()) {
    return payload.prompt.trim();
  }
  return item.id
    ? `${KIND_LABELS[item.kind ?? ''] ?? 'Mục'} (${item.id.slice(-6)})`
    : 'Chưa đặt tên';
}

/**
 * Normalizes API errors for SC-19 admin content flows (04 §6, 07 §12).
 *
 * @param {unknown} err
 * @param {string} fallbackMessage
 * @returns {{
 *   message: string,
 *   retryable: boolean,
 *   isConflict: boolean,
 *   currentVersion: number | null,
 *   isIncomplete: boolean,
 *   fieldErrors: Record<string, string>,
 *   fieldDetails: Array<{ path: string, code: string, message: string }>,
 * }}
 */
export function formatAdminContentError(err, fallbackMessage) {
  if (!(err instanceof ApiError)) {
    return {
      message:
        err instanceof Error && err.message ? err.message : fallbackMessage,
      retryable: false,
      isConflict: false,
      currentVersion: null,
      isIncomplete: false,
      fieldErrors: {},
      fieldDetails: [],
    };
  }

  const rawFields = Array.isArray(err.details?.fields)
    ? err.details.fields.filter(
        (f) => f && typeof f.path === 'string' && typeof f.message === 'string',
      )
    : [];

  if (err.isVersionConflict()) {
    const rawCurrent = err.details?.currentVersion;
    const currentVersion =
      typeof rawCurrent === 'number' && Number.isInteger(rawCurrent)
        ? rawCurrent
        : null;
    return {
      message:
        currentVersion !== null
          ? `Học liệu đã thay đổi ở phiên khác (phiên bản hiện tại: v${currentVersion}). Vui lòng tải lại bản mới nhất trước khi lưu.`
          : 'Học liệu đã thay đổi ở phiên khác. Vui lòng tải lại bản mới nhất.',
      retryable: false,
      isConflict: true,
      currentVersion,
      isIncomplete: false,
      fieldErrors: {},
      fieldDetails: [],
    };
  }

  if (err.code === 'CONTENT_INCOMPLETE') {
    return {
      message:
        err.message ||
        'Học liệu chưa đủ điều kiện xuất bản. Vui lòng bổ sung các trường hoặc liên kết còn thiếu.',
      retryable: false,
      isConflict: false,
      currentVersion: null,
      isIncomplete: true,
      fieldErrors: err.getFieldErrors(),
      fieldDetails: rawFields,
    };
  }

  if (err.isValidationError()) {
    return {
      message: err.message || 'Dữ liệu học liệu chưa hợp lệ. Hãy kiểm tra lại.',
      retryable: false,
      isConflict: false,
      currentVersion: null,
      isIncomplete: false,
      fieldErrors: err.getFieldErrors(),
      fieldDetails: rawFields,
    };
  }

  if (err.isRateLimited()) {
    const seconds =
      typeof err.retryAfter === 'number' && err.retryAfter > 0
        ? Math.ceil(err.retryAfter)
        : null;
    return {
      message: seconds
        ? `Thao tác quá nhanh. Vui lòng chờ ${seconds} giây rồi thử lại.`
        : 'Thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.',
      retryable: true,
      isConflict: false,
      currentVersion: null,
      isIncomplete: false,
      fieldErrors: {},
      fieldDetails: [],
    };
  }

  if (err.code === 'CSRF_INVALID') {
    return {
      message:
        'Phiên bảo mật biểu mẫu đã hết hiệu lực. Vui lòng bấm lưu lại lần nữa hoặc tải lại trang.',
      retryable: false,
      isConflict: false,
      currentVersion: null,
      isIncomplete: false,
      fieldErrors: {},
      fieldDetails: [],
    };
  }

  return {
    message: err.message || fallbackMessage,
    retryable: err.isRetryable(),
    isConflict: false,
    currentVersion: null,
    isIncomplete: false,
    fieldErrors: err.getFieldErrors(),
    fieldDetails: rawFields,
  };
}
