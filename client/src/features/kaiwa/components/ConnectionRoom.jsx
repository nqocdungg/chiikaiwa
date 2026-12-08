import { useState } from 'react';
import { ConnectionState, Track } from 'livekit-client';
import { Button, Icon } from '../../../components/ui/controls.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import roomLogo from '../../../assets/brand/chii-logo.svg';
import { usePreJoinMedia } from '../use-prejoin-media.js';
import { LeaveDialog } from './LeaveDialog.jsx';
import { LocalCameraPreview } from './LocalCameraPreview.jsx';
import { MicrophoneLevel } from './MicrophoneLevel.jsx';

const connectionLabels = {
  token: 'Đang xin vé vào phòng',
  transport: 'Đang kết nối cuộc gọi',
  devices: 'Đang bật thiết bị đã chọn',
};
const devices = /** @type {const} */ ([
  ['camera', 'Máy ảnh', 'camera'],
  ['microphone', 'Micrô', 'mic'],
]);

/** @param {{live: ReturnType<typeof import('../use-session-room.js').useSessionRoom>, onHome: () => void, partnerName?: string}} props */
export function ConnectionRoom({ live, onHome, partnerName }) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [joiningTracks, setJoiningTracks] = useState(
    /** @type {import('../use-prejoin-media.js').PreparedInput[]} */ ([]),
  );
  const media = live.media;
  const connected = media?.room.state === ConnectionState.Connected;
  const recovering = media?.room.state === ConnectionState.Reconnecting;
  const ready =
    !!live.session && live.session.status !== 'ended' && !live.accessDenied;
  const canJoin = ready && !live.connecting && !live.leaving;
  const preview = usePreJoinMedia(
    canJoin && !connected && !recovering && !confirmLeave,
  );
  const local = media?.room.localParticipant;
  const publishedCamera = connected
    ? local?.getTrackPublication(Track.Source.Camera)?.videoTrack
    : undefined;
  const camera =
    publishedCamera ??
    (live.connecting
      ? joiningTracks.find(([device]) => device === 'camera')?.[1]
      : preview.devices.camera.track);
  const microphone = live.connecting
    ? joiningTracks.find(([device]) => device === 'microphone')?.[1]
    : preview.devices.microphone.track;
  const progress = live.connectionStep
    ? connectionLabels[live.connectionStep]
    : recovering
      ? 'Đang khôi phục kết nối cuộc gọi'
      : connected && ready
        ? media?.room.remoteParticipants.size
          ? 'Đang xác nhận hai người đã kết nối'
          : `Đang chờ ${partnerName || 'người kia'} vào phòng`
        : '';
  const connectionError =
    live.mediaError ||
    (ready &&
    !live.connecting &&
    media?.room.state === ConnectionState.Disconnected
      ? 'Kết nối cuộc gọi đã gián đoạn. Hãy thử lại.'
      : '');
  const description = !live.session
    ? live.error
      ? 'Không truy cập được phiên'
      : 'Đang tải trạng thái phiên'
    : live.session.status === 'ended'
      ? 'Phiên đã kết thúc'
      : 'Camera và micro là tùy chọn.';

  function openLeave() {
    preview.stop();
    setConfirmLeave(true);
  }

  function join() {
    const tracks = preview.takeTracks();
    setJoiningTracks(tracks);
    void live.connect(tracks);
  }

  return (
    <section className="ck-connection-screen" data-screen-id="SC-07">
      <Dialog
        open={!confirmLeave}
        friendly
        className="ck-prejoin-dialog"
        footerClassName="ck-connection-actions"
        title="Sẵn sàng vào phòng?"
        description={description}
        onClose={() => (live.accessDenied ? onHome() : openLeave())}
        closeLabel="Hủy kết nối phòng"
        footer={
          <>
            {live.accessDenied ? (
              <Button variant="ghost" onClick={onHome}>
                Về trang chủ
              </Button>
            ) : (
              <Button
                variant="ghost"
                disabled={live.leaving}
                onClick={openLeave}
              >
                Hủy và rời phiên
              </Button>
            )}
            {live.error && !live.accessDenied && (
              <Button onClick={() => live.refresh()}>
                Thử tải lại trạng thái
              </Button>
            )}
            {!connected &&
              !recovering &&
              !live.connecting &&
              !live.accessDenied && (
                <Button variant="primary" disabled={!canJoin} onClick={join}>
                  {connectionError ? 'Thử lại kết nối' : 'Vào phòng'}
                </Button>
              )}
          </>
        }
      >
        {ready && (
          <div className="ck-prejoin-layout">
            <div className="ck-prejoin-video">
              <LocalCameraPreview
                track={camera}
                pending={preview.devices.camera.pending}
              />
              {camera && !publishedCamera && (
                <span className="ck-camera-preview-label">Chỉ bạn thấy</span>
              )}
            </div>
            <div className="ck-prejoin-settings">
              {devices.map(([device, label, icon]) => {
                const setup = preview.devices[device];
                const enabled = live.connecting
                  ? joiningTracks.some(([input]) => input === device)
                  : connected
                    ? !!(device === 'camera'
                        ? local?.isCameraEnabled
                        : local?.isMicrophoneEnabled)
                    : !!setup.track;
                const pending = connected
                  ? media?.pendingDevices.has(device)
                  : setup.pending;
                return (
                  <div className="ck-device-row" key={device}>
                    <span className="ck-device-icon">
                      <Icon name={icon} />
                    </span>
                    <div>
                      <label htmlFor={`ck-device-${device}`}>{label}</label>
                      <small id={`ck-device-${device}-status`}>
                        {pending
                          ? 'Đang kiểm tra…'
                          : enabled
                            ? 'Đang bật'
                            : 'Đang tắt'}
                      </small>
                      {device === 'microphone' &&
                        microphone?.mediaStreamTrack && (
                          <MicrophoneLevel
                            track={microphone.mediaStreamTrack}
                          />
                        )}
                      {setup.error && (
                        <p role="alert" className="ck-error">
                          {setup.error}
                        </p>
                      )}
                    </div>
                    <input
                      id={`ck-device-${device}`}
                      className="ck-device-switch"
                      role="switch"
                      type="checkbox"
                      checked={enabled}
                      aria-describedby={`ck-device-${device}-status`}
                      disabled={
                        live.leaving ||
                        live.connecting ||
                        recovering ||
                        !!pending
                      }
                      onChange={() => {
                        if (connected) void media?.setDevice(device, !enabled);
                        else void preview.toggle(device);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="ck-join-progress" role="status" hidden={!progress}>
          <img src={roomLogo} alt="" width="42" height="46" decoding="sync" />
          <div>
            <p>{progress}</p>
            <div className="ck-join-progress-track" aria-hidden="true" />
          </div>
        </div>
        {[live.error, connectionError, ...(media?.deviceErrors.values() ?? [])]
          .filter(Boolean)
          .map((message, index) => (
            <p role="alert" className="ck-error" key={index}>
              {message}
            </p>
          ))}
      </Dialog>
      {confirmLeave && (
        <LeaveDialog
          onCancel={() => setConfirmLeave(false)}
          onConfirm={() => {
            void live.leave();
          }}
          pending={live.leaving}
          partnerName={partnerName}
        />
      )}
    </section>
  );
}
