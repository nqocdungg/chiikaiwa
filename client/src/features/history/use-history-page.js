import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * @template {{id: string}} T
 * @param {(cursor: string|null, signal: AbortSignal) => Promise<import('./history-api.js').HistoryPage<T>>} readPage
 */
export function useHistoryPage(readPage) {
  const [items, setItems] = useState(/** @type {T[]} */ ([]));
  const [totalCount, setTotalCount] = useState(
    /** @type {number|null} */ (null),
  );
  const [cursor, setCursor] = useState(/** @type {string|null} */ (null));
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(/** @type {unknown} */ (null));
  const request = useRef(/** @type {AbortController|null} */ (null));

  const fetchPage = useCallback(
    /** @param {string|null} nextCursor */
    async (nextCursor) => {
      if (request.current) return;
      const controller = new AbortController();
      request.current = controller;
      setPending(true);
      setError(null);
      try {
        const page = await readPage(nextCursor, controller.signal);
        if (controller.signal.aborted) return;
        setItems((previous) => {
          if (!nextCursor) return page.items;
          const known = new Set(previous.map((item) => item.id));
          return [
            ...previous,
            ...page.items.filter((item) => !known.has(item.id)),
          ];
        });
        setCursor(page.nextCursor ?? null);
        if (
          typeof page.totalCount === 'number' &&
          Number.isSafeInteger(page.totalCount) &&
          page.totalCount >= 0
        ) {
          setTotalCount(page.totalCount);
        }
        setLoaded(true);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure);
      } finally {
        if (request.current === controller) request.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    },
    [readPage],
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchPage(null);
    });
    return () => {
      active = false;
      request.current?.abort();
      request.current = null;
    };
  }, [fetchPage]);

  return {
    items,
    totalCount,
    loaded,
    pending,
    error,
    hasMore: Boolean(cursor),
    more: () => {
      if (cursor) void fetchPage(cursor);
    },
    retry: () => void fetchPage(loaded ? cursor : null),
  };
}
