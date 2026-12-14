import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createIdempotencyKey } from '../../services/api-client.js';
import { getIdentityEpoch, onClearPrivateCache } from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';
import { AuthContext } from '../auth/auth-context.js';
import { isGuestExpiryError } from '../guest/guest-expiry.js';
import {
  getSessionHints,
  getSessionPersonal,
  putSessionNote,
  saveSessionKnowledge,
  unsaveSessionKnowledge,
} from './session-learning-api.js';

/** @param {unknown} error @param {string} fallback */
function errorMessage(error, fallback) {
  return error instanceof ApiError || error instanceof Error
    ? error.message
    : fallback;
}

/**
 * Personal tools are independent from shared controller state. The hook keeps
 * the note draft mounted while the right panel is switched or collapsed.
 * @param {{sessionId: string, enabled?: boolean, cardId?: string, scenarioVersionId?: string, deckVersionId?: string}} input
 */
export function useSessionTools({
  sessionId,
  enabled = true,
  cardId,
  scenarioVersionId,
  deckVersionId,
}) {
  const auth = useContext(AuthContext);
  const authRef = useRef(auth);
  const [personal, setPersonal] = useState(
    /** @type {import('./session-learning-api.js').PersonalSession|null} */ (
      null
    ),
  );
  const [personalPending, setPersonalPending] = useState(true);
  const [personalError, setPersonalError] = useState('');
  const [note, setNoteState] = useState('');
  const [noteStatus, setNoteStatus] = useState(
    /** @type {'loading'|'saved'|'draft'|'saving'|'error'|'conflict'} */ (
      'loading'
    ),
  );
  const [noteError, setNoteError] = useState('');
  const [hints, setHints] = useState(/** @type {string[]} */ ([]));
  const [knowledge, setKnowledge] = useState(
    /** @type {import('./session-learning-api.js').HintKnowledge[]} */ ([]),
  );
  const [hintsPending, setHintsPending] = useState(false);
  const [hintsError, setHintsError] = useState('');
  const [hintsReload, setHintsReload] = useState(0);
  const [knowledgePending, setKnowledgePending] = useState(
    /** @type {Set<string>} */ (new Set()),
  );
  const [knowledgeErrors, setKnowledgeErrors] = useState(
    /** @type {Record<string, string>} */ ({}),
  );
  const draftRef = useRef('');
  const dirtyRef = useRef(false);
  const personalRef = useRef(personal);
  const savingPromiseRef = useRef(/** @type {Promise<boolean>|null} */ (null));
  const saveFailureRef = useRef(
    /** @type {{status: 'error'|'conflict', message: string}|null} */ (null),
  );
  const aliveRef = useRef(true);
  const hintsGeneration = useRef(0);
  const pendingKnowledgeIds = useRef(new Set(/** @type {string[]} */ ([])));
  const noteRetryRef = useRef(
    /** @type {{intent: string, key: string}|null} */ (null),
  );
  const activeControllersRef = useRef(
    /** @type {Set<AbortController>} */ (new Set()),
  );

  useEffect(() => {
    authRef.current = auth;
  }, [auth]);

  useEffect(() => {
    personalRef.current = personal;
  }, [personal]);

  useEffect(() => {
    const controllers = activeControllersRef.current;
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      for (const controller of controllers) {
        controller.abort();
      }
      controllers.clear();
    };
  }, []);

  const clearPrivateToolState = useCallback(() => {
    for (const controller of activeControllersRef.current) {
      controller.abort();
    }
    activeControllersRef.current.clear();
    personalRef.current = null;
    draftRef.current = '';
    dirtyRef.current = false;
    saveFailureRef.current = null;
    noteRetryRef.current = null;
    pendingKnowledgeIds.current.clear();
    setPersonal(null);
    setNoteState('');
    setNoteStatus('saved');
    setNoteError('');
    setPersonalError('');
    setHints([]);
    setKnowledge([]);
    setHintsError('');
    setKnowledgePending(new Set());
    setKnowledgeErrors({});
  }, []);

  useEffect(
    () => onClearPrivateCache(clearPrivateToolState),
    [clearPrivateToolState],
  );

  const loadPersonal = useCallback(async () => {
    if (!enabled) return;
    const controller = new AbortController();
    activeControllersRef.current.add(controller);
    const startEpoch = getIdentityEpoch();
    setPersonalPending(true);
    setPersonalError('');
    try {
      const loaded = await getSessionPersonal(sessionId, controller.signal);
      if (!aliveRef.current || startEpoch !== getIdentityEpoch()) return;
      setPersonal(loaded);
      personalRef.current = loaded;
      if (!dirtyRef.current) {
        const value = loaded.note ?? '';
        draftRef.current = value;
        setNoteState(value);
        setNoteStatus('saved');
      }
    } catch (error) {
      if (
        !controller.signal.aborted &&
        aliveRef.current &&
        startEpoch === getIdentityEpoch()
      ) {
        if (isGuestExpiryError(error, authRef.current?.kind)) {
          clearPrivateToolState();
          authRef.current?.expireGuest?.(
            error instanceof ApiError ? error : null,
          );
          return;
        }
        setPersonalError(
          errorMessage(error, 'Không tải được dữ liệu cá nhân của phiên.'),
        );
        setNoteStatus('error');
        setNoteError('Không tải được ghi chú. Hãy thử lại.');
      }
    } finally {
      activeControllersRef.current.delete(controller);
      if (aliveRef.current && startEpoch === getIdentityEpoch()) {
        setPersonalPending(false);
      }
    }
    return () => controller.abort();
  }, [clearPrivateToolState, enabled, sessionId]);

  useEffect(() => {
    let stopped = false;
    queueMicrotask(() => {
      if (!stopped) void loadPersonal();
    });
    return () => {
      stopped = true;
    };
  }, [loadPersonal]);

  useEffect(() => {
    setHints([]);
    setKnowledge([]);
    setHintsError('');
    setKnowledgeErrors({});
    hintsGeneration.current += 1;
    if (!cardId) {
      setHintsPending(false);
      return undefined;
    }
    const controllers = activeControllersRef.current;
    const controller = new AbortController();
    controllers.add(controller);
    const startEpoch = getIdentityEpoch();
    setHintsPending(true);
    void getSessionHints(sessionId, cardId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
          return;
        }
        setHints(data.hints);
        setKnowledge(data.knowledge);
      })
      .catch((error) => {
        if (!controller.signal.aborted && startEpoch === getIdentityEpoch()) {
          if (isGuestExpiryError(error, authRef.current?.kind)) {
            clearPrivateToolState();
            authRef.current?.expireGuest?.(
              error instanceof ApiError ? error : null,
            );
            return;
          }
          setHintsError(
            errorMessage(error, 'Không tải được gợi ý của tình huống.'),
          );
        }
      })
      .finally(() => {
        controllers.delete(controller);
        if (!controller.signal.aborted && startEpoch === getIdentityEpoch()) {
          setHintsPending(false);
        }
      });
    return () => {
      controllers.delete(controller);
      controller.abort();
    };
  }, [cardId, clearPrivateToolState, hintsReload, sessionId]);

  const saveNote = useCallback(async () => {
    if (savingPromiseRef.current) return savingPromiseRef.current;
    const current = personalRef.current;
    if (!current) return false;
    const startEpoch = getIdentityEpoch();
    const value = draftRef.current;
    const intent = `${current.noteVersion}:${value}`;
    const key =
      noteRetryRef.current?.intent === intent
        ? noteRetryRef.current.key
        : createIdempotencyKey();
    const pending = (async () => {
      const controller = new AbortController();
      activeControllersRef.current.add(controller);
      noteRetryRef.current = null;
      saveFailureRef.current = null;
      setNoteStatus('saving');
      setNoteError('');
      try {
        const updated = await putSessionNote(
          sessionId,
          current.noteVersion,
          value,
          { idempotencyKey: key, signal: controller.signal },
        );
        if (!aliveRef.current || startEpoch !== getIdentityEpoch()) {
          return false;
        }
        personalRef.current = updated;
        setPersonal(updated);
        if (draftRef.current === value) {
          dirtyRef.current = false;
          setNoteStatus('saved');
          return true;
        }
        setNoteStatus('draft');
        return false;
      } catch (error) {
        if (!aliveRef.current || startEpoch !== getIdentityEpoch()) {
          return false;
        }
        if (isGuestExpiryError(error, authRef.current?.kind)) {
          clearPrivateToolState();
          authRef.current?.expireGuest?.(
            error instanceof ApiError ? error : null,
          );
          return false;
        }
        if (error instanceof ApiError && error.isVersionConflict()) {
          const message =
            'Ghi chú đã thay đổi ở nơi khác. Bản đang nhập vẫn được giữ.';
          saveFailureRef.current = { status: 'conflict', message };
          setNoteStatus('conflict');
          setNoteError(message);
        } else {
          if (error instanceof ApiError && error.isRetryable())
            noteRetryRef.current = { intent, key };
          const message = errorMessage(
            error,
            'Chưa lưu được ghi chú. Bản nhập vẫn được giữ.',
          );
          saveFailureRef.current = { status: 'error', message };
          setNoteStatus('error');
          setNoteError(message);
        }
        return false;
      } finally {
        activeControllersRef.current.delete(controller);
      }
    })();
    savingPromiseRef.current = pending;
    try {
      return await pending;
    } finally {
      savingPromiseRef.current = null;
    }
  }, [clearPrivateToolState, sessionId]);

  const savePendingNote = useCallback(async () => {
    if (savingPromiseRef.current) await savingPromiseRef.current;
    if (!dirtyRef.current) return true;
    return saveNote();
  }, [saveNote]);

  const getPendingNote = useCallback(() => {
    if (!dirtyRef.current) return null;
    return {
      noteDraft: draftRef.current,
      noteFailure: saveFailureRef.current,
    };
  }, []);

  /** @param {string} value */
  function setNote(value) {
    dirtyRef.current = true;
    draftRef.current = value;
    saveFailureRef.current = null;
    setNoteState(value);
    setNoteError('');
    setNoteStatus('draft');
  }

  async function resolveNoteConflict() {
    const controller = new AbortController();
    activeControllersRef.current.add(controller);
    const startEpoch = getIdentityEpoch();
    try {
      const loaded = await getSessionPersonal(sessionId, controller.signal);
      if (!aliveRef.current || startEpoch !== getIdentityEpoch()) return;
      personalRef.current = loaded;
      setPersonal(loaded);
      setNoteError('');
      setNoteStatus('draft');
    } catch (error) {
      if (aliveRef.current && startEpoch === getIdentityEpoch()) {
        if (isGuestExpiryError(error, authRef.current?.kind)) {
          clearPrivateToolState();
          authRef.current?.expireGuest?.(
            error instanceof ApiError ? error : null,
          );
          return;
        }
        setNoteError(
          errorMessage(error, 'Chưa tải được phiên bản ghi chú mới.'),
        );
      }
    } finally {
      activeControllersRef.current.delete(controller);
    }
  }

  /** @param {string} knowledgeId */
  async function toggleKnowledge(knowledgeId) {
    if (
      pendingKnowledgeIds.current.has(knowledgeId) ||
      !scenarioVersionId ||
      !deckVersionId
    )
      return;
    const item = knowledge.find((entry) => entry.id === knowledgeId);
    if (!item) return;
    const controller = new AbortController();
    activeControllersRef.current.add(controller);
    const startEpoch = getIdentityEpoch();
    const generation = hintsGeneration.current;
    pendingKnowledgeIds.current.add(knowledgeId);
    setKnowledgePending(new Set(pendingKnowledgeIds.current));
    setKnowledgeErrors((current) => ({ ...current, [knowledgeId]: '' }));
    /** @param {import('./session-learning-api.js').HintKnowledge} next */
    function replaceItem(next) {
      setKnowledge((current) =>
        current.map((entry) => (entry.id === knowledgeId ? next : entry)),
      );
    }
    replaceItem({ ...item, isSaved: !item.isSaved });
    try {
      const options = {
        idempotencyKey: createIdempotencyKey(),
        signal: controller.signal,
      };
      let savedItem;
      if (item.isSaved) {
        if (!item.savedItem) throw new Error('Cần tải lại trạng thái lưu.');
        await unsaveSessionKnowledge(item.savedItem, options);
      } else {
        const saved = await saveSessionKnowledge(
          item,
          { sessionId, scenarioVersionId, deckVersionId },
          options,
        );
        savedItem = { id: saved.id, version: saved.version };
      }
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch())
        return;
      if (generation !== hintsGeneration.current) {
        setHintsReload((current) => current + 1);
        return;
      }
      replaceItem({ ...item, isSaved: Boolean(savedItem), savedItem });
    } catch (error) {
      if (!controller.signal.aborted && startEpoch === getIdentityEpoch()) {
        if (isGuestExpiryError(error, authRef.current?.kind)) {
          clearPrivateToolState();
          authRef.current?.expireGuest?.(
            error instanceof ApiError ? error : null,
          );
          return;
        }
        if (generation !== hintsGeneration.current) return;
        replaceItem(item);
        if (
          (item.isSaved && !item.savedItem) ||
          (error instanceof ApiError &&
            (error.isVersionConflict() ||
              error.status === 404 ||
              error.isRetryable()))
        ) {
          setHintsReload((current) => current + 1);
        }
        setKnowledgeErrors((current) => ({
          ...current,
          [knowledgeId]: errorMessage(
            error,
            'Không cập nhật được mục kiến thức này.',
          ),
        }));
      }
    } finally {
      activeControllersRef.current.delete(controller);
      if (startEpoch === getIdentityEpoch()) {
        pendingKnowledgeIds.current.delete(knowledgeId);
        setKnowledgePending(new Set(pendingKnowledgeIds.current));
      }
    }
  }

  return {
    personal,
    personalPending,
    personalError,
    reloadPersonal: loadPersonal,
    note,
    noteStatus,
    noteError,
    setNote,
    saveNote,
    savePendingNote,
    getPendingNote,
    resolveNoteConflict,
    hints,
    knowledge,
    hintsPending,
    hintsError,
    reloadHints: () => setHintsReload((current) => current + 1),
    knowledgePending,
    knowledgeErrors,
    toggleKnowledge,
  };
}
