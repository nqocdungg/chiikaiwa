import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { ApiError } from '../../services/errors.js';
import { AuthContext } from '../auth/auth-context.js';
import { GuestTrialBanner } from '../guest/GuestTrialBanner.jsx';
import { isGuestExpiryError } from '../guest/guest-expiry.js';
import { readLibrary } from '../library/library-api.js';
import {
  clearQuizLeaveMarker,
  hasActiveQuizMarker,
  hasPendingQuizMarkerClear,
  useQuizLeaveGuard,
} from './use-quiz-leave-guard.js';

/**
 * @param {{
 *   deckVersionId?: string,
 *   sourceSessionId?: string,
 *   currentIndex?: number,
 *   total?: number,
 *   answeredCount?: number,
 *   hasDraft?: boolean,
 *   clearStaleMarker?: boolean,
 *   children: React.ReactNode,
 * }} props
 */
export function QuizLayout({
  deckVersionId,
  sourceSessionId,
  currentIndex,
  total,
  answeredCount = 0,
  hasDraft = false,
  clearStaleMarker = false,
  children,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useContext(AuthContext);
  const authRef = useRef(auth);
  const isMountedRef = useRef(true);

  useEffect(() => {
    authRef.current = auth;
  }, [auth]);
  const exitingRef = useRef(false);
  const [topicState, setTopicState] = useState(
    /** @type {{ id: string, title: string } | null} */ (null),
  );
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (clearStaleMarker) {
      void clearQuizLeaveMarker(location.pathname);
    }
  }, [clearStaleMarker, location.pathname]);

  useEffect(() => {
    if (!deckVersionId) return undefined;
    let active = true;
    const controller = new AbortController();

    readLibrary(
      `/topic-versions/${encodeURIComponent(deckVersionId)}`,
      controller.signal,
    )
      .then((data) => {
        if (active && data?.title) {
          setTopicState({ id: deckVersionId, title: data.title });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const currentAuth = authRef.current;
        if (isGuestExpiryError(err, currentAuth?.kind)) {
          currentAuth?.expireGuest?.(err instanceof ApiError ? err : null);
        }
        // Lỗi tải tiêu đề khác không được chặn làm quiz
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [deckVersionId]);

  const topicTitle =
    topicState && topicState.id === deckVersionId ? topicState.title : '';

  const exitTarget = sourceSessionId
    ? `/sessions/${encodeURIComponent(sourceSessionId)}/summary`
    : deckVersionId
      ? `/topics/${encodeURIComponent(deckVersionId)}`
      : '/topics';

  const handleBlockedLeave = useCallback(() => {
    setShowLeaveDialog(true);
  }, []);

  const releaseGuard = useQuizLeaveGuard({
    active: hasDraft,
    onBlocked: handleBlockedLeave,
  });

  const leaveNow = async () => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    releaseGuard();
    const routeKey = location.pathname;
    if (hasActiveQuizMarker(routeKey) || hasPendingQuizMarkerClear()) {
      await clearQuizLeaveMarker(routeKey);
    }
    if (isMountedRef.current) {
      navigate(exitTarget, { replace: true });
    }
  };

  const handleExitClick = () => {
    if (hasDraft) {
      setShowLeaveDialog(true);
    } else {
      void leaveNow();
    }
  };

  const handleConfirmExit = () => {
    setShowLeaveDialog(false);
    void leaveNow();
  };

  const progressPercent =
    total && total > 0 ? Math.round((answeredCount / total) * 100) : 0;

  return (
    <div className="ck-quiz-layout" data-screen-id="SC-15">
      <header className="ck-quiz-header">
        <div className="ck-quiz-header-left">
          <Button
            variant="ghost"
            size="compact"
            className="ck-quiz-exit-btn"
            onClick={handleExitClick}
            aria-label="Thoát lượt ôn"
          >
            <span aria-hidden="true">←</span> Thoát lượt ôn
          </Button>
          {topicTitle && (
            <span className="ck-quiz-topic-title" title={topicTitle}>
              {topicTitle}
            </span>
          )}
          <span className="ck-quiz-badge">QUIZ</span>
        </div>

        {(auth?.kind === 'guest' && auth?.status === 'active') ||
        (typeof currentIndex === 'number' && typeof total === 'number') ? (
          <div className="ck-quiz-header-right">
            <GuestTrialBanner compact />
            {typeof currentIndex === 'number' && typeof total === 'number' && (
              <span
                className="ck-quiz-counter-pill"
                aria-label={`Câu ${currentIndex + 1} trên ${total}`}
              >
                Câu {currentIndex + 1}/{total}
              </span>
            )}
          </div>
        ) : null}
      </header>

      {typeof total === 'number' && total > 0 && (
        <div
          className="ck-quiz-progress-bar-container"
          role="progressbar"
          aria-valuenow={answeredCount}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label="Tiến độ trả lời quiz"
        >
          <div
            className="ck-quiz-progress-bar"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      <main className="ck-quiz-main">{children}</main>

      {showLeaveDialog && (
        <Dialog
          open={showLeaveDialog}
          title="Rời bài quiz?"
          onClose={() => setShowLeaveDialog(false)}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setShowLeaveDialog(false)}
              >
                Ở lại làm tiếp
              </Button>
              <Button variant="danger" onClick={handleConfirmExit}>
                Rời khỏi
              </Button>
            </>
          }
        >
          <p>
            Câu trả lời chưa nộp sẽ mất. Bạn có chắc chắn muốn rời bài quiz?
          </p>
        </Dialog>
      )}
    </div>
  );
}
