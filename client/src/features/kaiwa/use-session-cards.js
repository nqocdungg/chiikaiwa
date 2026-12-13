import { useEffect, useRef, useState } from 'react';
import { api, createIdempotencyKey } from '../../services/api-client.js';
import { getIdentityEpoch } from '../../services/cache.js';

/** @param {import('./session-api.js').Session|null} session @param {(next?: import('./session-api.js').Session) => void} [refresh] */
export function useSessionCards(session, refresh) {
  const [decks, setDecks] = useState(
    /** @type {Array<{versionId: string, title: string, level: string, scenarioCount: number}>} */ ([]),
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const busy = useRef(false);
  const retry = useRef(
    /** @type {{signature: string, key: string}|null} */ (null),
  );
  const scope = useRef({ alive: true, epoch: getIdentityEpoch() });
  const id = session?.id;
  const needsDecks =
    !!session && !session.deckVersionId && session.status === 'active';
  useEffect(() => {
    const current = { alive: true, epoch: getIdentityEpoch() };
    scope.current = current;
    return () => {
      current.alive = false;
    };
  }, [id]);
  useEffect(() => {
    if (!id || !needsDecks) return undefined;
    const abort = new AbortController();
    const epoch = getIdentityEpoch();
    async function load() {
      await Promise.resolve();
      if (abort.signal.aborted) return;
      setLoading(true);
      setError('');
      try {
        const items = [];
        let cursor = '';
        do {
          const response = await api.get(
            `/sessions/${encodeURIComponent(id ?? '')}/deck-options${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
            { signal: abort.signal },
          );
          if (
            abort.signal.aborted ||
            getIdentityEpoch() !== epoch ||
            response.epoch !== epoch
          )
            return;
          const data =
            /** @type {{items: typeof decks, nextCursor?: string|null}} */ (
              response.data
            );
          items.push(...data.items);
          cursor = data.nextCursor ?? '';
        } while (cursor);
        setDecks(items);
      } catch (failure) {
        if (!abort.signal.aborted && getIdentityEpoch() === epoch)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Không tải được bộ hội thoại.',
          );
      } finally {
        if (!abort.signal.aborted && getIdentityEpoch() === epoch)
          setLoading(false);
      }
    }
    void load();
    return () => abort.abort();
  }, [id, needsDecks, reload]);
  /** @param {string} path @param {Record<string, unknown>} [body] */
  async function command(path, body = {}) {
    if (!session || session.status !== 'active' || busy.current) return;
    const current = scope.current;
    if (!current.alive || current.epoch !== getIdentityEpoch()) return;
    const payload = { expectedVersion: session.version, ...body };
    const signature = JSON.stringify([session.id, path, payload]);
    if (retry.current?.signature !== signature)
      retry.current = { signature, key: createIdempotencyKey() };
    busy.current = true;
    setPending(true);
    setError('');
    const valid = () => current.alive && current.epoch === getIdentityEpoch();
    try {
      const response = await api.post(
        `/sessions/${encodeURIComponent(session.id)}/${path}`,
        payload,
        { idempotencyKey: retry.current.key },
      );
      if (!valid() || response.epoch !== current.epoch) return;
      const data =
        /** @type {import('./session-api.js').Session & {session?: import('./session-api.js').Session}} */ (
          response.data
        );
      retry.current = null;
      refresh?.(data.session ?? data);
    } catch (failure) {
      if (!valid()) return;
      const status = /** @type {{status?: number}} */ (failure)?.status;
      if (status && status < 500) retry.current = null;
      setError(
        failure instanceof Error
          ? failure.message
          : 'Chưa xác nhận được thao tác. Hãy thử lại.',
      );
      refresh?.();
    } finally {
      busy.current = false;
      if (valid()) setPending(false);
    }
  }
  return {
    decks,
    loading,
    error,
    pending,
    command,
    retryLoad: () => setReload((value) => value + 1),
  };
}
