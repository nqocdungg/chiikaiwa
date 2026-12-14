import { useCallback, useEffect, useRef, useState } from 'react';
import { createIdempotencyKey } from '../../services/api-client.js';
import { getCachedPage, pageWriter } from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';

/**
 * @template T
 * @param {(cursor: string|null, signal: AbortSignal) => Promise<import('./library-api.js').Page<T>>} load
 * @param {boolean} [resetOnLoadChange]
 * @param {string} [cacheKey]
 */
export function useLibraryPage(load, resetOnLoadChange = false, cacheKey = '') {
  const [initial] = useState(
    () =>
      /** @type {import('./library-api.js').Page<T>|undefined} */ (
        getCachedPage(cacheKey)
      ),
  );
  const [data, setData] = useState(initial?.items ?? null);
  const [cursor, setCursor] = useState(initial?.nextCursor ?? null);
  const [error, setError] = useState(/** @type {unknown} */ (null));
  const [pending, setPending] = useState(!initial);
  const request = useRef(/** @type {AbortController|null} */ (null));
  const [loadedBy, setLoadedBy] = useState(() => load);
  const current = !resetOnLoadChange || loadedBy === load;

  const fetchPage = useCallback(
    /** @param {string|null} next */
    async (next, allowCache = false) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      setError(null);
      const cached = allowCache
        ? /** @type {import('./library-api.js').Page<T>|undefined} */ (
            getCachedPage(cacheKey)
          )
        : undefined;
      const remember = pageWriter(cacheKey);
      setPending(!cached);
      try {
        const page = cached ?? (await load(next, controller.signal));
        if (controller.signal.aborted) return;
        if (!next && !cached) remember(page);
        if (resetOnLoadChange) setLoadedBy(() => load);
        setData((items) =>
          next ? [...(items ?? []), ...page.items] : page.items,
        );
        setCursor(page.nextCursor ?? null);
      } catch (err) {
        if (!controller.signal.aborted) {
          if (resetOnLoadChange) setLoadedBy(() => load);
          if (!next) {
            setData(null);
            setCursor(null);
          }
          setError(err);
        }
      } finally {
        if (request.current === controller) {
          request.current = null;
          setPending(false);
        }
      }
    },
    [load, resetOnLoadChange, cacheKey],
  );

  useEffect(() => {
    let stopped = false;
    queueMicrotask(() => {
      if (!stopped) void fetchPage(null, true);
    });
    return () => {
      stopped = true;
      request.current?.abort();
      request.current = null;
    };
  }, [fetchPage]);

  return {
    data: current ? data : null,
    setData,
    error: current ? error : null,
    pending: !current || pending,
    hasMore: current && Boolean(cursor),
    more: () => fetchPage(cursor),
    reload: () => fetchPage(null),
  };
}

/** @param {unknown} error @param {string} fallback */
export function libraryError(error, fallback) {
  return error instanceof ApiError ? error.message : fallback;
}

/** @param {(error: unknown) => boolean} [keepIntent] */
export function useLibraryWrite(keepIntent) {
  const request = useRef(/** @type {AbortController|null} */ (null));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const retry = useRef(
    /** @type {{intent: string, key: string}|null} */ (null),
  );

  useEffect(() => () => request.current?.abort(), []);

  /**
   * @param {string} intent
   * @param {(options: {idempotencyKey: string, signal: AbortSignal}) => Promise<void>} perform
   * @param {() => void} refresh
   */
  async function write(intent, perform, refresh) {
    if (request.current) return;
    const controller = new AbortController();
    const key =
      retry.current?.intent === intent
        ? retry.current.key
        : createIdempotencyKey();
    request.current = controller;
    retry.current = null;
    setError('');
    setPending(true);
    try {
      await perform({ idempotencyKey: key, signal: controller.signal });
    } catch (err) {
      if (controller.signal.aborted) return;
      if ((err instanceof ApiError && err.isRetryable()) || keepIntent?.(err)) {
        retry.current = { intent, key };
        setError('Chưa xác nhận được kết quả. Hãy bấm lại để thử tiếp.');
      } else if (
        err instanceof ApiError &&
        (err.isVersionConflict() || [404, 410].includes(err.status))
      ) {
        setError('Trạng thái đã thay đổi. Danh sách đang được tải lại.');
        refresh();
      } else {
        setError(libraryError(err, 'Không cập nhật được mục này.'));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return { write, error, pending };
}
