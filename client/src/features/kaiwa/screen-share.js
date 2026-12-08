import { ConnectionState } from 'livekit-client';
import { createIdempotencyKey } from '../../services/api-client.js';
import { ApiError } from '../../services/errors.js';
import { claimScreenShare, releaseScreenShare } from './session-api.js';

/** @typedef {ReturnType<typeof import('./media-room.js').createMediaRoom>} Media */
/** @typedef {import('./session-api.js').Session} Session */
/** @typedef {import('livekit-client').LocalVideoTrack} LocalTrack */
/**
 * @typedef {Object} ScreenShareView
 * @property {'claim'|'stop'|'retry-release'|null} action
 * @property {string} [status]
 * @property {string} [error]
 * @property {{ownerKey: string, track: import('livekit-client').VideoTrack}} [video]
 */
/**
 * @typedef {Object} Attempt
 * @property {Media} media
 * @property {string} identity
 * @property {string} sid
 * @property {string} partnerSid
 * @property {string} [key]
 * @property {number} version
 * @property {'picking'|'claiming'|'retry-claim'|'waiting'|'publishing'|'sharing'|'releasing'|'retry-release'} phase
 * @property {boolean} [granted]
 * @property {LocalTrack} [track]
 * @property {string} [releaseKey]
 */

/** @param {{
 * sessionId: string,
 * epoch: number,
 * signal: AbortSignal,
 * isCurrent: () => boolean,
 * snapshot: () => {session: Session|null, media: Media|null, synchronized: boolean},
 * acceptSession: (session: Session) => void,
 * refresh: (requireSync?: boolean) => void,
 * onChange: (view: ScreenShareView) => void,
 * }} options */
export function createScreenShare({
  sessionId,
  epoch,
  signal,
  isCurrent,
  snapshot,
  acceptSession,
  refresh,
  onChange,
}) {
  /** @type {Attempt|null} */
  let attempt = null;
  let error = '';
  let retryAt = 0;

  /** @param {Media} media */
  function partner(media) {
    const identity = media.room.localParticipant.identity;
    const member = snapshot().session?.members.find(
      (item) => item.actorKey !== identity,
    );
    return member && media.room.remoteParticipants.get(member.actorKey);
  }

  /** @param {Attempt} current */
  function inSameCall(current) {
    const { session, media } = snapshot();
    return (
      isCurrent() &&
      session?.status === 'active' &&
      media === current.media &&
      media.room.state === ConnectionState.Connected &&
      media.room.localParticipant.identity === current.identity &&
      media.room.localParticipant.sid === current.sid &&
      partner(media)?.sid === current.partnerSid &&
      !!partner(media)
    );
  }

  /** @param {Attempt} current */
  function ownsGrant(current) {
    const share = snapshot().session?.screenShare;
    return (
      share?.ownerKey === current.identity &&
      (share.state === 'active' ||
        (share.state === 'granting' && !current.granted))
    );
  }

  /** @param {Session} session */
  function mayClaim(session) {
    if (!attempt) return session.screenShare.state === 'idle';
    return (
      attempt.phase === 'retry-claim' &&
      (session.screenShare.state === 'idle' || ownsGrant(attempt))
    );
  }

  /** @param {Attempt} current */
  function canPublish(current) {
    return (
      attempt === current &&
      inSameCall(current) &&
      snapshot().synchronized &&
      ownsGrant(current) &&
      snapshot().session?.screenShare.state === 'active' &&
      current.media.canPublishScreen()
    );
  }

  /** @param {Attempt} current */
  function discardTrack(current) {
    const track = current.track;
    current.track = undefined;
    if (track) {
      track.mediaStreamTrack.removeEventListener('ended', sync);
      void current.media.stopScreen(track).catch(() => {});
    }
  }

  function reset() {
    const previous = attempt;
    attempt = null;
    if (previous) discardTrack(previous);
  }

  /** @param {unknown} failure */
  function retryable(failure) {
    if (!(failure instanceof ApiError)) return false;
    if (failure.isRateLimited()) {
      retryAt = Date.now() + (failure.retryAfter ?? 0) * 1000;
      return true;
    }
    return failure.isRetryable() || failure.status >= 500;
  }

  /** @param {Attempt} current */
  async function release(current) {
    if (attempt !== current || current.phase === 'releasing') return;
    if (!inSameCall(current) || !ownsGrant(current)) {
      reset();
      sync();
      return;
    }
    current.phase = 'releasing';
    current.releaseKey ??= createIdempotencyKey();
    discardTrack(current);
    sync();
    let requireSync = false;
    try {
      const result = await releaseScreenShare(
        sessionId,
        current.releaseKey,
        signal,
      );
      if (!isCurrent() || result.epoch !== epoch) return;
      acceptSession(result.data);
    } catch (failure) {
      if (attempt !== current || !inSameCall(current)) return;
      if (retryable(failure)) current.phase = 'retry-release';
      else reset();
      error = 'Chưa xác nhận được việc trả quyền chia sẻ màn hình.';
      requireSync = true;
    } finally {
      if (isCurrent()) {
        refresh(requireSync);
        sync();
      }
    }
  }

  function sync() {
    if (!isCurrent()) return;
    const { session, media, synchronized } = snapshot();
    const share = session?.screenShare;
    const current = attempt;
    if (current) {
      if (
        !inSameCall(current) ||
        (current.phase === 'retry-claim' &&
          share?.state === 'idle' &&
          session &&
          session.version > current.version) ||
        (!['picking', 'claiming', 'retry-claim'].includes(current.phase) &&
          !ownsGrant(current))
      ) {
        if (current.phase === 'waiting' || current.phase === 'publishing')
          error =
            'Quyền chia sẻ đã hết. Bạn có thể xin lại khi phòng sẵn sàng.';
        reset();
      } else if (current.phase === 'waiting') {
        if (share?.state === 'active') current.granted = true;
        if (current.track?.mediaStreamTrack.readyState !== 'live') {
          void release(current);
          return;
        }
        if (canPublish(current)) {
          void publish(current, current.track);
          return;
        }
      } else if (
        current.phase === 'publishing' ||
        current.phase === 'sharing'
      ) {
        if (
          current.track?.mediaStreamTrack.readyState !== 'live' ||
          !current.media.canPublishScreen() ||
          (current.phase === 'sharing' &&
            current.media.screenTrack(current.identity) !== current.track)
        ) {
          void release(current);
          return;
        }
      } else if (
        current.phase === 'claiming' &&
        current.track?.mediaStreamTrack.readyState === 'ended'
      ) {
        // The request can still grant permission even though capture stopped.
        discardTrack(current);
      }
    }

    /** @type {ScreenShareView} */
    const view = { action: null, error };
    const active =
      session?.status === 'active' &&
      media?.room.state === ConnectionState.Connected &&
      !!partner(media);
    const ownerKey = share?.ownerKey;
    const localOwner =
      !!ownerKey && ownerKey === media?.room.localParticipant.identity;
    const track =
      active &&
      share?.state === 'active' &&
      ownerKey &&
      (!localOwner || attempt?.phase === 'sharing')
        ? media.screenTrack(ownerKey)
        : undefined;
    if (ownerKey && track) view.video = { ownerKey, track };

    if (attempt?.phase === 'sharing') view.action = 'stop';
    else if (
      attempt?.phase === 'retry-release' &&
      synchronized &&
      Date.now() >= retryAt
    )
      view.action = 'retry-release';
    else if (
      active &&
      synchronized &&
      Date.now() >= retryAt &&
      mayClaim(session)
    )
      view.action = 'claim';

    if (attempt?.phase === 'claiming' || attempt?.phase === 'waiting')
      view.status = 'Đang xin quyền chia sẻ màn hình…';
    else if (attempt?.phase === 'picking')
      view.status = 'Đang chọn màn hình chia sẻ…';
    else if (attempt?.phase === 'publishing')
      view.status = 'Đang bắt đầu chia sẻ màn hình…';
    else if (attempt?.phase === 'releasing' || share?.state === 'revoking')
      view.status = 'Đang trả quyền chia sẻ màn hình…';
    else if (ownerKey && !track && !view.action)
      view.status = localOwner
        ? 'Quyền chia sẻ đang được giữ.'
        : `${session?.members.find((member) => member.actorKey === ownerKey)?.displayName?.trim() || 'Người kia'} đang giữ quyền chia sẻ.`;
    onChange(view);
  }

  async function claim() {
    const { session, media, synchronized } = snapshot();
    const remote = media && partner(media);
    if (
      !isCurrent() ||
      session?.status !== 'active' ||
      !media ||
      !remote ||
      !synchronized ||
      media.room.state !== ConnectionState.Connected ||
      Date.now() < retryAt
    )
      return;
    const identity = media.room.localParticipant.identity;
    if (!mayClaim(session) || (attempt && !inSameCall(attempt))) return;
    if (!media.canCaptureScreen()) {
      error = 'Trình duyệt hiện tại không hỗ trợ chia sẻ màn hình.';
      sync();
      return;
    }
    const current = attempt ?? {
      media,
      identity,
      sid: media.room.localParticipant.sid,
      partnerSid: remote.sid,
      version: session.version,
      phase: 'picking',
    };
    attempt = current;
    current.phase = 'picking';
    error = '';
    sync();

    /** @type {LocalTrack} */
    let track;
    try {
      // Open the browser picker while the Share click still has user activation.
      track = await media.captureScreen();
    } catch (failure) {
      if (attempt !== current || !inSameCall(current)) return;
      // A retry can still own a grant from an earlier unacknowledged request.
      if (current.key) current.phase = 'retry-claim';
      else reset();
      error =
        failure &&
        typeof failure === 'object' &&
        'name' in failure &&
        failure.name === 'NotAllowedError'
          ? 'Bạn đã hủy hoặc trình duyệt từ chối chia sẻ màn hình.'
          : 'Không thể chia sẻ màn hình. Hãy thử lại.';
      sync();
      return;
    }

    const latest = snapshot();
    if (
      attempt !== current ||
      !inSameCall(current) ||
      !latest.synchronized ||
      !latest.session ||
      track.mediaStreamTrack.readyState !== 'live' ||
      (latest.session.screenShare.state !== 'idle' &&
        !(current.key && ownsGrant(current)))
    ) {
      track.stop();
      if (attempt === current) {
        reset();
        error = 'Trạng thái phòng đã thay đổi. Hãy thử chia sẻ lại.';
        sync();
      }
      return;
    }

    if (
      !current.key ||
      (latest.session.screenShare.state === 'idle' &&
        latest.session.version > current.version)
    ) {
      current.key = createIdempotencyKey();
      current.version = latest.session.version;
    }
    current.track = track;
    track.mediaStreamTrack.addEventListener('ended', sync);
    current.phase = 'claiming';
    sync();
    let requireSync = false;
    try {
      const result = await claimScreenShare(
        sessionId,
        current.version,
        current.key,
        signal,
      );
      if (!isCurrent() || result.epoch !== epoch) return;
      if (attempt === current && inSameCall(current)) {
        const share = result.data.screenShare;
        if (
          share.ownerKey === current.identity &&
          ['active', 'granting'].includes(share.state)
        ) {
          current.phase = 'waiting';
          current.granted = share.state === 'active';
        } else {
          reset();
          error = 'Quyền chia sẻ chưa được cấp.';
        }
      }
      acceptSession(result.data);
    } catch (failure) {
      if (attempt !== current || !inSameCall(current)) return;
      if (retryable(failure)) {
        discardTrack(current);
        current.phase = 'retry-claim';
      } else reset();
      error =
        failure instanceof ApiError && failure.code === 'SCREEN_SHARE_BUSY'
          ? 'Quyền chia sẻ đã được giữ. Hãy chờ quyền được trả.'
          : failure instanceof ApiError && failure.code === 'VERSION_CONFLICT'
            ? 'Trạng thái phòng đã thay đổi. Hãy thử chia sẻ lại.'
            : failure instanceof Error
              ? failure.message
              : 'Chưa xin được quyền chia sẻ.';
      requireSync = true;
    } finally {
      if (isCurrent()) {
        refresh(requireSync);
        sync();
      }
    }
  }

  /** @param {Attempt} current @param {LocalTrack} track */
  async function publish(current, track) {
    current.phase = 'publishing';
    sync();
    try {
      await current.media.publishScreen(track);
      if (
        attempt !== current ||
        current.phase !== 'publishing' ||
        !canPublish(current)
      ) {
        discardTrack(current);
        await release(current);
        return;
      }
      current.phase = 'sharing';
      sync();
    } catch {
      if (attempt !== current || current.phase !== 'publishing' || !isCurrent())
        return;
      error = 'Không thể chia sẻ màn hình. Hãy thử lại.';
      await release(current);
    }
  }

  return {
    sync,
    reset,
    claim,
    async stop() {
      if (
        !attempt ||
        Date.now() < retryAt ||
        !['sharing', 'retry-release'].includes(attempt.phase) ||
        (attempt.phase === 'retry-release' && !snapshot().synchronized)
      )
        return;
      if (attempt.phase === 'retry-release') error = '';
      await release(attempt);
    },
  };
}
