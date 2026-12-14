import { useContext, useEffect, useReducer, useRef, useState } from 'react';
import {
  getIdentityEpoch,
  invalidateSessionHistory,
  onClearPrivateCache,
} from '../../services/cache.js';
import { createIdempotencyKey } from '../../services/api-client.js';
import { ApiError } from '../../services/errors.js';
import { AuthContext } from '../auth/auth-context.js';
import { isGuestExpiryError } from '../guest/guest-expiry.js';
import { createMediaRoom } from './media-room.js';
import { createScreenShare } from './screen-share.js';
import { getMediaToken, getSession, leaveSession } from './session-api.js';

/** @param {string} sessionId */
export function useSessionRoom(sessionId) {
  const auth = useContext(AuthContext);
  const authRef = useRef(auth);
  useEffect(() => {
    authRef.current = auth;
  }, [auth]);
  const [session, setSession] = useState(
    /** @type {import('./session-api.js').Session|null} */ (null),
  );
  const [messages, setMessages] = useState(
    /** @type {{id: string, sender: string, text: string}[]} */ ([]),
  );
  const [error, setError] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [connectionStep, setConnectionStep] = useState(
    /** @type {'token'|'transport'|'devices'|null} */ (null),
  );
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const [accessDenied, setAccessDenied] = useState(false);
  const [accessStatus, setAccessStatus] = useState(
    /** @type {number|null} */ (null),
  );
  const sessionRef = useRef(
    /** @type {import('./session-api.js').Session|null} */ (null),
  );
  const acceptSessionRef = useRef(
    /** @type {(session: import('./session-api.js').Session) => void} */ (
      () => {}
    ),
  );
  const shareRef = useRef(
    /** @type {ReturnType<typeof createScreenShare>|null} */ (null),
  );
  const [screenShare, setScreenShare] = useState(
    /** @type {import('./screen-share.js').ScreenShareView} */ ({
      action: null,
    }),
  );
  const [, update] = useReducer((value) => value + 1, 0);
  const mediaRef = useRef(
    /** @type {ReturnType<typeof createMediaRoom>|null} */ (null),
  );
  const [media, setMedia] = useState(
    /** @type {ReturnType<typeof createMediaRoom>|null} */ (null),
  );
  const scope = useRef({ alive: false, epoch: 0 });
  const requestRef = useRef(/** @type {AbortController|null} */ (null));
  const refreshRef = useRef(() => {});
  const leaveKey = useRef(createIdempotencyKey());
  const connectingRef = useRef(false);
  const leavingRef = useRef(false);
  const leaveRequested = useRef(false);
  const connectionGeneration = useRef(0);
  const stopJoinTracks = useRef(/** @type {(() => void)|null} */ (null));
  useEffect(() => {
    const current = { alive: true, epoch: getIdentityEpoch() };
    const generation = connectionGeneration;
    scope.current = current;
    const abort = new AbortController();
    requestRef.current = abort;
    let delay = 2000;
    let failures = 0;
    let busy = false;
    let requested = false;
    let ended = false;
    let synchronized = false;
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    const valid = () => current.alive && current.epoch === getIdentityEpoch();
    const sharing = createScreenShare({
      sessionId,
      epoch: current.epoch,
      signal: abort.signal,
      isCurrent: () => valid() && !ended && !leavingRef.current,
      snapshot: () => ({
        session: sessionRef.current,
        media: mediaRef.current,
        synchronized,
      }),
      acceptSession,
      refresh: (requireSync) => {
        if (requireSync) synchronized = false;
        void refresh();
      },
      onChange: setScreenShare,
    });
    shareRef.current = sharing;
    acceptSessionRef.current = acceptSession;
    sessionRef.current = null;
    /** @param {import('./session-api.js').Session} snapshot */
    function acceptSession(snapshot) {
      if (
        !valid() ||
        ended ||
        (sessionRef.current && sessionRef.current.version > snapshot.version)
      )
        return;
      sessionRef.current = snapshot;
      synchronized = true;
      setSession(snapshot);
      if (snapshot.status === 'ended') {
        invalidateSessionHistory();
        void endMedia()?.catch(() => {});
      } else sharing.sync();
    }
    function endMedia() {
      ended = true;
      clearTimeout(timer);
      connectionGeneration.current++;
      stopJoinTracks.current?.();
      sharing.reset();
      setScreenShare({ action: null });
      setMessages([]);
      const previous = mediaRef.current;
      mediaRef.current = null;
      setMedia(null);
      return previous?.dispose();
    }
    async function refresh() {
      if (!valid() || ended) return;
      if (busy) {
        requested = true;
        return;
      }
      clearTimeout(timer);
      busy = true;
      let succeeded = false;
      try {
        const result = await getSession(sessionId, abort.signal);
        if (!valid() || result.epoch !== current.epoch) return;
        acceptSession(result.data);
        setError('');
        delay = 2000;
        failures = 0;
        succeeded = true;
      } catch (failure) {
        if (!valid()) return;
        const status = /** @type {{status?: number}} */ (failure)?.status;
        if (
          status === 401 ||
          status === 403 ||
          status === 404 ||
          status === 410
        ) {
          sessionRef.current = null;
          setSession(null);
          setAccessDenied(true);
          setAccessStatus(status);
          await endMedia();
          if (isGuestExpiryError(failure, authRef.current?.kind)) {
            authRef.current?.expireGuest?.(
              failure instanceof ApiError ? failure : null,
            );
          }
        } else {
          synchronized = false;
          sharing.sync();
        }
        setError(
          failure instanceof Error
            ? failure.message
            : 'Không tải được trạng thái phiên.',
        );
        delay = Math.min(2000 * 2 ** Math.min(failures++, 3), 16000);
      } finally {
        busy = false;
        if (valid() && !ended) {
          timer = setTimeout(refresh, requested && succeeded ? 0 : delay);
          requested = false;
        }
      }
    }
    refreshRef.current = () => {
      void refresh();
    };
    queueMicrotask(refresh);
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', refreshVisible);
    const unsubscribe = onClearPrivateCache(() => {
      current.alive = false;
      abort.abort();
      void endMedia();
      sessionRef.current = null;
      setSession(null);
      setAccessDenied(true);
      setMessages([]);
      setError(
        'Danh tính đã thay đổi. Hãy mở lại phòng với tài khoản hiện tại.',
      );
    });
    return () => {
      document.removeEventListener('visibilitychange', refreshVisible);
      unsubscribe();
      current.alive = false;
      sharing.reset();
      generation.current++;
      stopJoinTracks.current?.();
      abort.abort();
      clearTimeout(timer);
      void mediaRef.current?.dispose();
      mediaRef.current = null;
    };
  }, [sessionId]);
  const valid = () =>
    scope.current.alive && scope.current.epoch === getIdentityEpoch();
  /** @param {import('./use-prejoin-media.js').PreparedInput[]} [prepared] */
  async function connect(prepared = []) {
    const pending = [...prepared];
    function stopPending() {
      for (const [, track] of pending.splice(0)) track.stop();
    }
    if (
      !session ||
      session.status === 'ended' ||
      connectingRef.current ||
      leaveRequested.current ||
      !valid()
    ) {
      stopPending();
      return;
    }
    connectingRef.current = true;
    stopJoinTracks.current = stopPending;
    const attempt = ++connectionGeneration.current;
    const currentScope = scope.current;
    const isCurrent = () =>
      valid() &&
      scope.current === currentScope &&
      attempt === connectionGeneration.current;
    /** @type {ReturnType<typeof createMediaRoom>|null} */
    let createdMedia = null;
    setConnectionStep('token');
    setMediaError('');
    try {
      await mediaRef.current?.dispose();
      if (!isCurrent()) return;
      mediaRef.current = null;
      shareRef.current?.sync();
      setMedia(null);
      const result = await getMediaToken(sessionId, requestRef.current?.signal);
      if (!isCurrent() || result.epoch !== currentScope.epoch) return;
      const media = createMediaRoom({
        sessionId,
        memberKeys: session.members.map((member) => member.actorKey),
        onChange: () => {
          if (isCurrent()) {
            shareRef.current?.sync();
            update();
          }
        },
        onMessage: (message) => {
          if (isCurrent())
            setMessages((previous) =>
              previous.some((item) => item.id === message.id)
                ? previous
                : [...previous.slice(-199), message],
            );
        },
        onSessionUpdate: (version) => {
          if (isCurrent() && version > (sessionRef.current?.version ?? -1))
            refreshRef.current();
        },
        onPresenceChange: () => {
          if (isCurrent()) refreshRef.current();
        },
      });
      mediaRef.current = media;
      setMedia(media);
      createdMedia = media;
      setConnectionStep('transport');
      await media.connect(result.data);
      if (!isCurrent()) {
        if (!leaveRequested.current || mediaRef.current !== media)
          await media.dispose();
        return;
      }
      if (pending.length) setConnectionStep('devices');
      const publishing = Promise.all(
        pending
          .splice(0)
          .map(([device, track]) => media.setDevice(device, true, track)),
      );
      refreshRef.current();
      await publishing;
    } catch (failure) {
      if (
        leaveRequested.current &&
        createdMedia &&
        mediaRef.current === createdMedia
      )
        return;
      await createdMedia?.dispose();
      if (mediaRef.current === createdMedia) {
        mediaRef.current = null;
        shareRef.current?.sync();
        if (isCurrent()) setMedia(null);
      }
      if (isCurrent())
        setMediaError(
          failure instanceof Error
            ? failure.message
            : 'Không kết nối được cuộc gọi.',
        );
    } finally {
      stopPending();
      if (stopJoinTracks.current === stopPending) stopJoinTracks.current = null;
      connectingRef.current = false;
      if (valid()) setConnectionStep(null);
    }
  }
  async function leave() {
    if (leavingRef.current || !valid()) return;
    leavingRef.current = true;
    leaveRequested.current = true;
    connectionGeneration.current++;
    stopJoinTracks.current?.();
    setLeaving(true);
    setLeaveError('');
    setError('');
    shareRef.current?.reset();
    setScreenShare({ action: null });
    try {
      mediaRef.current?.stopLocalCapture();
      setMessages([]);
      const result = await leaveSession(sessionId, leaveKey.current);
      if (valid() && result.epoch === scope.current.epoch) {
        acceptSessionRef.current(result.data);
        refreshRef.current();
      }
    } catch (failure) {
      if (isGuestExpiryError(failure, authRef.current?.kind)) {
        authRef.current?.expireGuest?.(
          failure instanceof ApiError ? failure : null,
        );
        return;
      }
      if (valid()) {
        setLeaveError(
          failure instanceof Error
            ? failure.message
            : 'Chưa xác nhận được việc rời phiên. Hãy thử lại.',
        );
        refreshRef.current();
      }
    } finally {
      leavingRef.current = false;
      if (valid()) {
        setLeaving(false);
        shareRef.current?.sync();
      }
    }
  }
  return {
    session,
    messages,
    media,
    error,
    mediaError,
    connecting: connectionStep !== null,
    connectionStep,
    leaving,
    ...(leaveError ? { leaveError } : {}),
    accessDenied,
    screenShare,
    claimScreen: () => shareRef.current?.claim(),
    stopScreen: () => shareRef.current?.stop(),
    accessStatus,
    connect,
    leave,
    refresh: (
      /** @type {import('./session-api.js').Session|undefined} */ next = undefined,
    ) => {
      if (!valid()) return;
      if (next?.id === sessionId) acceptSessionRef.current(next);
      refreshRef.current();
    },
  };
}
