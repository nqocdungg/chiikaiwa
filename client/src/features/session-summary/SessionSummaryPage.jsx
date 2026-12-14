import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { useAuth } from '../auth/use-auth.js';
import {
  isCredentialInvalidError,
  isGuestExpiryError,
} from '../guest/guest-expiry.js';
import {
  deleteSessionNote,
  getSessionPersonal,
  getSessionSummary,
  putSessionNote,
  putSessionSelfAssessment,
} from '../kaiwa/session-learning-api.js';
import { createIdempotencyKey } from '../../services/api-client.js';
import {
  getCachedPage,
  getIdentityEpoch,
  onClearPrivateCache,
  pageWriter,
} from '../../services/cache.js';
import { ApiError } from '../../services/errors.js';
import { libraryPath, readLibrary } from '../library/library-api.js';
import { SafetyActionDialog } from '../safety/SafetyActionDialog.jsx';
import {
  resolvePartnerDisplayName,
  resolveSessionPartner,
} from '../safety/safety-api.js';
import { SessionSummary } from './SessionSummary.jsx';

/** @param {unknown} error @param {string} fallback */
function message(error, fallback) {
  return error instanceof Error ? error.message : fallback;
}

/** @param {any[]} sources @param {AbortSignal} signal */
async function readSavedKnowledge(sources, signal) {
  const wanted = new Set(sources.map((source) => source.knowledgeVersionId));
  const decks = [...new Set(sources.map((source) => source.deckVersionId))];
  const found = new Map();
  for (const deckVersionId of decks) {
    let cursor = null;
    do {
      signal.throwIfAborted();
      const page =
        /** @type {{items: import('../library/library-api.js').Knowledge[], nextCursor?: string|null}} */ (
          await readLibrary(
            libraryPath(
              `/topic-versions/${encodeURIComponent(deckVersionId)}/knowledge`,
              { cursor },
            ),
            signal,
          )
        );
      for (const item of page.items) {
        if (wanted.has(item.versionId)) found.set(item.versionId, item);
      }
      cursor = page.nextCursor ?? null;
    } while (cursor && found.size < wanted.size);
  }
  return sources
    .map((source) => found.get(source.knowledgeVersionId))
    .filter((item, index, items) => item && items.indexOf(item) === index);
}

/**
 * @typedef {{data: import('../kaiwa/session-learning-api.js').SessionSummaryData,
 * knowledge?: import('../library/library-api.js').Knowledge[]}} SummarySnapshot
 */

function SummarySkeleton() {
  return (
    <main className="ck-summary ck-summary-skeleton" aria-busy="true">
      <p role="status">Đang tải tổng kết phiên…</p>
      <div className="ck-summary-placeholder" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="ck-summary-grid" aria-hidden="true">
        <div className="ck-summary-placeholder">
          <span />
          <span />
          <span />
        </div>
        <div className="ck-summary-placeholder">
          <span />
          <span />
          <span />
        </div>
      </div>
    </main>
  );
}

export function SessionSummaryPage() {
  const { sessionId = '' } = useParams();
  const { kind, user, guest } = useAuth();
  const cacheKey = kind === 'user' && user?.id ? 'summary:' + sessionId : '';
  return (
    <SummaryLoader
      key={JSON.stringify([kind, user?.id, guest?.sessionId, sessionId])}
      sessionId={sessionId}
      cacheKey={cacheKey}
    />
  );
}

/** @param {{sessionId: string, cacheKey: string}} props */
function SummaryLoader({ sessionId, cacheKey }) {
  const navigate = useNavigate();
  const { kind, expireGuest, invalidateSession } = useAuth();
  const [startEpoch] = useState(getIdentityEpoch);
  const [snapshot, setSnapshot] = useState(
    () => /** @type {SummarySnapshot|undefined} */ (getCachedPage(cacheKey)),
  );
  const [summaryRetry, setSummaryRetry] = useState(0);
  const [error, setError] = useState('');
  const load = useCallback(
    async (/** @type {AbortSignal} */ signal) => {
      const remember = pageWriter(cacheKey);
      setError('');
      try {
        const data = await getSessionSummary(sessionId, signal);
        if (signal.aborted || startEpoch !== getIdentityEpoch()) return;
        const result = { data };
        remember(result);
        setSnapshot(result);
      } catch (failure) {
        if (failure instanceof DOMException && failure.name === 'AbortError') {
          return;
        }
        if (!signal.aborted && startEpoch === getIdentityEpoch()) {
          const status = /** @type {{status?: number}} */ (failure)?.status;
          if (isGuestExpiryError(failure, kind)) {
            expireGuest?.(failure instanceof ApiError ? failure : null);
            navigate('/expired', { replace: true });
            return;
          }
          if (status === 403 || status === 404 || status === 410) {
            navigate('/expired', { replace: true });
            return;
          }
          if (isCredentialInvalidError(failure)) {
            invalidateSession?.(
              'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
            );
            navigate('/login', { replace: true });
            return;
          }
          setError(message(failure, 'Không tải được tổng kết phiên.'));
        }
      }
    },
    [
      cacheKey,
      expireGuest,
      invalidateSession,
      kind,
      navigate,
      sessionId,
      startEpoch,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    const unsubscribe = onClearPrivateCache(() => {
      controller.abort();
      setSnapshot(undefined);
      setError('');
    });
    queueMicrotask(() => {
      if (
        !snapshot &&
        !controller.signal.aborted &&
        startEpoch === getIdentityEpoch()
      )
        void load(controller.signal);
    });
    return () => {
      unsubscribe();
      controller.abort();
    };
  }, [load, summaryRetry, snapshot, startEpoch]);

  if (!snapshot && !error) return <SummarySkeleton />;
  if (!snapshot)
    return (
      <section className="ck-summary-status" role="alert">
        <h1>Chưa mở được tổng kết</h1>
        <p>{error || 'Không tìm thấy dữ liệu tổng kết.'}</p>
        <div className="ck-actions">
          <Button onClick={() => setSummaryRetry((value) => value + 1)}>
            Thử lại
          </Button>
          <Button
            variant="ghost"
            onClick={() => navigate(kind === 'guest' ? '/' : '/home')}
          >
            Về trang chính
          </Button>
        </div>
      </section>
    );

  return (
    <SummaryContent
      sessionId={sessionId}
      snapshot={snapshot}
      cacheKey={cacheKey}
    />
  );
}

/** @param {{sessionId: string, snapshot: SummarySnapshot, cacheKey: string}} props */
function SummaryContent({ sessionId, snapshot, cacheKey }) {
  const navigate = useNavigate();
  const location = useLocation();
  const carriedNote =
    /** @type {{sessionId?: string, noteDraft?: string, noteFailure?: {status: 'error'|'conflict', message: string}|null}|null} */ (
      location.state
    );
  const initialDraft =
    carriedNote?.sessionId === sessionId &&
    typeof carriedNote.noteDraft === 'string'
      ? carriedNote
      : null;
  const pendingNoteRef = useRef(initialDraft);
  const { kind, guest, user, expireGuest, invalidateSession, refreshSession } =
    useAuth();
  const [summary, setSummary] = useState(
    /** @type {import('../kaiwa/session-learning-api.js').SessionSummaryData|null} */ (
      snapshot.data
    ),
  );
  const [savedKnowledge, setSavedKnowledge] = useState(
    snapshot.knowledge ?? [],
  );
  const [knowledgeRetry, setKnowledgeRetry] = useState(0);
  const [knowledgeStatus, setKnowledgeStatus] = useState(
    snapshot.knowledge ? 'ready' : 'loading',
  );
  const { personal } = snapshot.data;
  const [note, setNote] = useState(
    initialDraft?.noteDraft ?? personal.note ?? '',
  );
  const hasDraft = initialDraft && note !== (personal.note ?? '');
  const [noteStatus, setNoteStatus] = useState(
    hasDraft ? (initialDraft.noteFailure?.status ?? 'draft') : 'saved',
  );
  const [noteError, setNoteError] = useState(
    hasDraft ? (initialDraft.noteFailure?.message ?? '') : '',
  );
  const [assessment, setAssessment] = useState({
    confidence: personal.selfAssessment?.confidence ?? null,
    comment: personal.selfAssessment?.comment ?? '',
  });
  const [assessmentStatus, setAssessmentStatus] = useState(
    personal.selfAssessment ? 'saved' : 'idle',
  );
  const [assessmentError, setAssessmentError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [safetyNotice, setSafetyNotice] = useState('');
  const noteRef = useRef(note);
  const assessmentRef = useRef(assessment);
  const noteRetry = useRef(
    /** @type {{intent: string, key: string}|null} */ (null),
  );
  const assessmentRetry = useRef(
    /** @type {{intent: string, key: string}|null} */ (null),
  );
  const loadControllerRef = useRef(/** @type {AbortController|null} */ (null));
  const writeControllerRef = useRef(/** @type {AbortController|null} */ (null));
  const [personalWritePending, setPersonalWritePending] = useState(false);
  const needsGuestDeadline = Boolean(
    summary && kind === 'guest' && !guest?.expiresAt,
  );

  const clearPrivateState = useCallback(() => {
    writeControllerRef.current = null;
    setPersonalWritePending(false);
    pendingNoteRef.current = null;
    noteRef.current = '';
    assessmentRef.current = { confidence: null, comment: '' };
    noteRetry.current = null;
    assessmentRetry.current = null;
    setSummary(null);
    setSavedKnowledge([]);
    setNote('');
    setNoteStatus('saved');
    setNoteError('');
    setAssessment({ confidence: null, comment: '' });
    setAssessmentStatus('idle');
    setAssessmentError('');
    setConfirmDelete(false);
    setDeleting(false);
    setSafetyOpen(false);
    setSafetyNotice('');
  }, []);

  useEffect(() => {
    return onClearPrivateCache(() => {
      loadControllerRef.current?.abort();
      writeControllerRef.current?.abort();
      clearPrivateState();
    });
  }, [clearPrivateState]);

  useEffect(
    () => () => {
      writeControllerRef.current?.abort();
      writeControllerRef.current = null;
    },
    [],
  );

  function finishPersonalWrite(/** @type {AbortController} */ controller) {
    if (writeControllerRef.current === controller) {
      writeControllerRef.current = null;
      setPersonalWritePending(false);
    }
  }

  useEffect(() => {
    if (needsGuestDeadline) {
      void refreshSession({ silent: true, requireGuestDeadline: true });
    }
  }, [needsGuestDeadline, refreshSession]);

  const handleActionAuthError = useCallback(
    (/** @type {unknown} */ failure, /** @type {number} */ startEpoch) => {
      if (startEpoch !== getIdentityEpoch()) {
        return true;
      }
      if (isGuestExpiryError(failure, kind)) {
        loadControllerRef.current?.abort();
        writeControllerRef.current?.abort();
        clearPrivateState();
        expireGuest?.(failure instanceof ApiError ? failure : null);
        navigate('/expired', { replace: true });
        return true;
      }
      if (isCredentialInvalidError(failure)) {
        loadControllerRef.current?.abort();
        writeControllerRef.current?.abort();
        clearPrivateState();
        invalidateSession?.(
          'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        );
        navigate('/login', { replace: true });
        return true;
      }
      return false;
    },
    [clearPrivateState, expireGuest, invalidateSession, kind, navigate],
  );

  const sources = summary?.savedSources;
  useEffect(() => {
    if (snapshot.knowledge || !sources?.length || needsGuestDeadline) return;
    const startEpoch = getIdentityEpoch();
    const controller = new AbortController();
    loadControllerRef.current = controller;
    const { signal } = controller;
    void readSavedKnowledge(sources, signal)
      .then((items) => {
        if (signal.aborted || startEpoch !== getIdentityEpoch()) return;
        if (cacheKey && getCachedPage(cacheKey) === snapshot) {
          pageWriter(cacheKey)({ data: snapshot.data, knowledge: items });
        }
        setSavedKnowledge(items);
        setKnowledgeStatus('ready');
      })
      .catch((failure) => {
        if (signal.aborted || startEpoch !== getIdentityEpoch()) return;
        if (handleActionAuthError(failure, startEpoch)) return;
        setKnowledgeStatus('error');
      });
    return () => controller.abort();
  }, [
    cacheKey,
    snapshot,
    sources,
    knowledgeRetry,
    handleActionAuthError,
    needsGuestDeadline,
  ]);

  async function saveNote() {
    if (!summary || noteStatus === 'saving') return;
    if (writeControllerRef.current) return;
    const controller = new AbortController();
    writeControllerRef.current = controller;
    setPersonalWritePending(true);
    const startEpoch = getIdentityEpoch();
    const value = noteRef.current;
    const intent = `${summary.personal.noteVersion}:${value}`;
    const key =
      noteRetry.current?.intent === intent
        ? noteRetry.current.key
        : createIdempotencyKey();
    noteRetry.current = null;
    setNoteStatus('saving');
    setNoteError('');
    try {
      const personal = await putSessionNote(
        sessionId,
        summary.personal.noteVersion,
        value,
        { idempotencyKey: key, signal: controller.signal },
      );
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
        return;
      }
      setSummary((current) => current && { ...current, personal });
      setNoteStatus(noteRef.current === value ? 'saved' : 'draft');
      if (noteRef.current === value && pendingNoteRef.current) {
        pendingNoteRef.current = null;
        navigate(location.pathname, { replace: true, state: null });
      }
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        return;
      }
      if (handleActionAuthError(failure, startEpoch)) {
        return;
      }
      if (failure instanceof ApiError && failure.isRetryable())
        noteRetry.current = { intent, key };
      setNoteStatus(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'conflict'
          : 'error',
      );
      setNoteError(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'Ghi chú đã thay đổi ở nơi khác. Bản đang nhập vẫn được giữ.'
          : message(failure, 'Chưa lưu được ghi chú.'),
      );
    } finally {
      finishPersonalWrite(controller);
    }
  }

  async function removeNote() {
    if (!summary || deleting) return;
    if (writeControllerRef.current) return;
    const controller = new AbortController();
    writeControllerRef.current = controller;
    setPersonalWritePending(true);
    const startEpoch = getIdentityEpoch();
    setDeleting(true);
    setNoteError('');
    try {
      await deleteSessionNote(sessionId, summary.personal.noteVersion, {
        idempotencyKey: createIdempotencyKey(),
        signal: controller.signal,
      });
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
        return;
      }
      const personal = await getSessionPersonal(sessionId, controller.signal);
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
        return;
      }
      setSummary((current) => current && { ...current, personal });
      noteRef.current = '';
      setNote('');
      setNoteStatus('saved');
      setConfirmDelete(false);
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        return;
      }
      if (handleActionAuthError(failure, startEpoch)) {
        return;
      }
      setNoteStatus(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'conflict'
          : 'error',
      );
      setNoteError(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'Ghi chú đã thay đổi ở nơi khác. Hãy tải lại trước khi xóa.'
          : message(failure, 'Chưa xóa được ghi chú.'),
      );
      setConfirmDelete(false);
    } finally {
      finishPersonalWrite(controller);
      if (!controller.signal.aborted && startEpoch === getIdentityEpoch()) {
        setDeleting(false);
      }
    }
  }

  async function saveAssessment() {
    if (
      !summary ||
      assessment.confidence === null ||
      assessmentStatus === 'saving'
    )
      return;
    if (writeControllerRef.current) return;
    const controller = new AbortController();
    writeControllerRef.current = controller;
    setPersonalWritePending(true);
    const startEpoch = getIdentityEpoch();
    const value = assessmentRef.current;
    const intent = `${summary.personal.version}:${value.confidence}:${value.comment}`;
    const key =
      assessmentRetry.current?.intent === intent
        ? assessmentRetry.current.key
        : createIdempotencyKey();
    assessmentRetry.current = null;
    setAssessmentStatus('saving');
    setAssessmentError('');
    try {
      const personal = await putSessionSelfAssessment(
        sessionId,
        summary.personal.version,
        {
          confidence: /** @type {number} */ (value.confidence),
          ...(value.comment ? { comment: value.comment } : {}),
        },
        { idempotencyKey: key, signal: controller.signal },
      );
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
        return;
      }
      setSummary((current) => current && { ...current, personal });
      setAssessmentStatus(
        assessmentRef.current.confidence === value.confidence &&
          assessmentRef.current.comment === value.comment
          ? 'saved'
          : 'draft',
      );
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        return;
      }
      if (handleActionAuthError(failure, startEpoch)) {
        return;
      }
      if (failure instanceof ApiError && failure.isRetryable())
        assessmentRetry.current = { intent, key };
      setAssessmentStatus(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'conflict'
          : 'error',
      );
      setAssessmentError(
        failure instanceof ApiError && failure.isVersionConflict()
          ? 'Tự đánh giá đã thay đổi ở nơi khác. Nội dung đang nhập vẫn được giữ.'
          : message(failure, 'Chưa lưu được tự đánh giá.'),
      );
    } finally {
      finishPersonalWrite(controller);
    }
  }

  async function refreshPersonalVersion() {
    if (writeControllerRef.current) return;
    const controller = new AbortController();
    writeControllerRef.current = controller;
    setPersonalWritePending(true);
    const startEpoch = getIdentityEpoch();
    try {
      const personal = await getSessionPersonal(sessionId, controller.signal);
      if (controller.signal.aborted || startEpoch !== getIdentityEpoch()) {
        return;
      }
      setSummary((current) => current && { ...current, personal });
      setNoteStatus((current) => (current === 'conflict' ? 'draft' : current));
      setAssessmentStatus((current) =>
        current === 'conflict' ? 'draft' : current,
      );
      setNoteError('');
      setAssessmentError('');
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') {
        return;
      }
      if (handleActionAuthError(failure, startEpoch)) {
        return;
      }
      const text = message(failure, 'Chưa tải được dữ liệu mới.');
      setNoteError(text);
      setAssessmentError(text);
    } finally {
      finishPersonalWrite(controller);
    }
  }

  if (!summary || needsGuestDeadline) return <SummarySkeleton />;

  const partner = resolveSessionPartner(summary.session?.members, {
    kind,
    userId: user?.id ?? null,
  });
  const partnerName = resolvePartnerDisplayName(partner);

  return (
    <>
      <SessionSummary
        sessionId={sessionId}
        summary={summary}
        savedKnowledge={savedKnowledge}
        knowledgeStatus={sources?.length ? knowledgeStatus : 'ready'}
        onRetryKnowledge={() => {
          setKnowledgeStatus('loading');
          setKnowledgeRetry((value) => value + 1);
        }}
        note={note}
        personalWritePending={personalWritePending}
        noteStatus={noteStatus}
        noteError={noteError}
        onNoteChange={(value) => {
          noteRef.current = value;
          setNote(value);
          setNoteStatus('draft');
          setNoteError('');
        }}
        onNoteSave={() => void saveNote()}
        onNoteDelete={() => setConfirmDelete(true)}
        onRefreshPersonal={() => void refreshPersonalVersion()}
        assessment={assessment}
        assessmentStatus={assessmentStatus}
        assessmentError={assessmentError}
        onAssessmentChange={(next) => {
          assessmentRef.current = next;
          setAssessment(next);
          setAssessmentStatus('draft');
          setAssessmentError('');
        }}
        onAssessmentSave={() => void saveAssessment()}
        onHome={() => navigate(kind === 'guest' ? '/' : '/home')}
        showHistoryLink={kind === 'user'}
        safetyNotice={safetyNotice}
        onOpenSafety={partner ? () => setSafetyOpen(true) : undefined}
      />
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Xóa ghi chú riêng?"
        description="Tự đánh giá của phiên vẫn được giữ nguyên."
        closeDisabled={deleting}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
            >
              Giữ ghi chú
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={() => void removeNote()}
            >
              Xóa ghi chú
            </Button>
          </>
        }
      >
        <p>Thao tác này chỉ xóa ghi chú của bạn trong phiên này.</p>
      </Dialog>
      {partner ? (
        <SafetyActionDialog
          open={safetyOpen}
          onClose={() => setSafetyOpen(false)}
          sessionId={sessionId}
          partner={partner}
          inActiveSession={false}
          isGuest={kind === 'guest'}
          onReported={() => {
            setSafetyNotice(
              'Báo cáo của bạn đã được tiếp nhận. Thao tác này không tự chặn đối tác.',
            );
          }}
          onBlocked={() => {
            setSafetyNotice(
              `Đã chặn ${partnerName}. Hai người sẽ không thể ghép cặp hoặc vào phòng qua mã mời.`,
            );
          }}
        />
      ) : null}
    </>
  );
}
