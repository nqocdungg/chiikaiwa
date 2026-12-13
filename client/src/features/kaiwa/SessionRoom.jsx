import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/controls.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { KaiwaRoom } from './KaiwaRoom.jsx';
import { useSessionRoom } from './use-session-room.js';
import { useSessionTools } from './use-session-tools.js';
import { useAuth } from '../auth/use-auth.js';
import { resolveSessionPartner } from '../safety/safety-api.js';

/** @param {{onRoomReady?: () => void}} props */
export function SessionRoom({ onRoomReady } = {}) {
  const { sessionId = '' } = useParams();
  return (
    <SessionRoomContent
      key={sessionId}
      sessionId={sessionId}
      onRoomReady={onRoomReady}
    />
  );
}

/** @param {{sessionId: string, onRoomReady?: () => void}} props */
function SessionRoomContent({ sessionId, onRoomReady }) {
  const live = useSessionRoom(sessionId);
  const [showSummary, setShowSummary] = useState(false);
  const selectionTimedOut =
    live.session?.status === 'ended' &&
    live.session.endReason === 'selection_timeout';
  const tools = useSessionTools({
    sessionId,
    enabled: Boolean(live.session) && !live.accessDenied,
    cardId: live.session?.currentCard?.id,
    scenarioVersionId: live.session?.currentCard?.scenarioVersionId,
    deckVersionId: live.session?.deckVersionId,
  });
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const { invalidateSession, kind, user } = auth;
  const partner = resolveSessionPartner(live.session?.members, {
    identityKey: live.media?.room.localParticipant.identity,
    kind,
    userId: user?.id,
  });
  const { savePendingNote, getPendingNote } = tools;
  const isExpired = auth?.status === 'expired';
  useEffect(() => {
    if (live.accessStatus !== 401 || kind === 'guest') return;
    invalidateSession?.('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    navigate('/login', { replace: true, state: { from: location } });
  }, [live.accessStatus, invalidateSession, kind, location, navigate]);
  useEffect(() => {
    if (isExpired) {
      navigate('/expired', { replace: true });
      return undefined;
    }
    if (live.session?.status !== 'ended' || (selectionTimedOut && !showSummary))
      return undefined;
    let active = true;
    void savePendingNote().then(() => {
      if (!active || auth?.status === 'expired') return;
      navigate(`/sessions/${encodeURIComponent(sessionId)}/summary`, {
        replace: true,
        state: { sessionId, ...getPendingNote() },
      });
    });
    return () => {
      active = false;
    };
  }, [
    auth?.status,
    isExpired,
    live.session?.status,
    selectionTimedOut,
    showSummary,
    navigate,
    sessionId,
    savePendingNote,
    getPendingNote,
  ]);
  if (live.accessStatus && live.accessStatus !== 401) {
    return <Navigate to="/expired" replace />;
  }
  if (live.accessStatus === 401) return null;
  if (live.leaveError && live.session?.status !== 'ended') {
    return (
      <section className="ck-connection-screen">
        <Dialog
          open
          closeDisabled
          onClose={() => {}}
          title="Chưa xác nhận được việc rời phòng"
          footer={
            <Button variant="primary" onClick={() => void live.leave()}>
              Thử rời lại
            </Button>
          }
        >
          <p role="alert">{live.leaveError}</p>
        </Dialog>
      </section>
    );
  }
  if (
    live.leaving ||
    (live.session?.status === 'ended' && !selectionTimedOut)
  ) {
    return (
      <p role="status">
        {live.leaving ? 'Đang rời phòng…' : 'Đang mở tổng kết phiên…'}
      </p>
    );
  }
  return (
    <>
      <KaiwaRoom
        initialStage="selecting"
        initialPanel={null}
        longContent={false}
        initialNoteError={false}
        showDemoTools={false}
        onHome={() => navigate('/')}
        onRoomReady={onRoomReady}
        live={live}
        tools={tools}
        partner={partner}
      />
      {selectionTimedOut && (
        <Dialog
          open
          friendly
          align="center"
          closeDisabled
          onClose={() => setShowSummary(true)}
          title="Phiên đã kết thúc"
          footer={
            <Button variant="primary" onClick={() => setShowSummary(true)}>
              Xem tổng kết
            </Button>
          }
        >
          <p>Hai bạn chưa chọn bộ hội thoại trong thời gian cho phép.</p>
        </Dialog>
      )}
    </>
  );
}
