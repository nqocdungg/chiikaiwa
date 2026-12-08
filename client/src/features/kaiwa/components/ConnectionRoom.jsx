import { useState } from 'react';
import { ConnectionState } from 'livekit-client';
import { Button, Icon } from '../../../components/ui/controls.jsx';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { LeaveDialog } from './LeaveDialog.jsx';
import { LocalCameraPreview } from './LocalCameraPreview.jsx';
import { usePreJoinMedia } from '../use-prejoin-media.js';

const roomDevices = /** @type {const} */ ([
  ['microphone', 'Micrô', 'mic', 'micOff'],
  ['camera', 'Camera', 'camera', 'cameraOff'],
]);

/** @param {{live: ReturnType<typeof import('../use-session-room.js').useSessionRoom>, onHome: () => void}} props */
export function ConnectionRoom({ live, onHome }) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const media = live.media;
  const connected = media?.room.state === ConnectionState.Connected;
  const canJoin =
    live.session &&
    live.session.status !== 'ended' &&
    !live.connecting &&
    !live.leaving &&
    !live.accessDenied;
  const canPreview = !!canJoin && !connected && !confirmLeave;
  const preview = usePreJoinMedia(canPreview);
  const description = !live.session
    ? live.error
      ? 'Không truy cập được phiên'
      : 'Đang tải trạng thái phiên'
    : live.session.status === 'ended'
      ? 'Phiên đã kết thúc'
      : 'Chọn micrô và camera trước khi vào phòng.';

  function confirmExit() {
    preview.stop();
    setConfirmLeave(true);
  }

  return (
    <section className="ck-connection-screen" data-screen-id="SC-07">
      <Dialog
        open={!confirmLeave}
        friendly
        className="ck-connection-dialog"
        footerClassName="ck-connection-actions"
        title="Sẵn sàng vào phòng?"
        description={description}
        onClose={() => (live.accessDenied ? onHome() : confirmExit())}
        closeLabel="Hủy kết nối phòng"
        headingAdornment={
          <div className="ck-ready-icon">
            <Icon name="mic" size={27} />
            <Icon name="camera" size={27} />
          </div>
        }
        footer={
          <>
            {live.accessDenied ? (
              <Button variant="ghost" size="compact" onClick={onHome}>
                Về trang chủ
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="compact"
                disabled={live.leaving}
                onClick={confirmExit}
              >
                Hủy và rời phiên
              </Button>
            )}
            {live.error && !live.accessDenied && (
              <Button
                appearance="sticker"
                variant="secondary"
                size="compact"
                onClick={live.refresh}
              >
                Thử tải lại trạng thái
              </Button>
            )}
            {!connected && !live.accessDenied && (
              <Button
                appearance="sticker"
                variant="primary"
                size="compact"
                loading={live.connecting}
                disabled={!canJoin}
                onClick={() => void live.connect(preview.takeTracks())}
              >
                {live.connecting
                  ? 'Đang kết nối…'
                  : live.mediaError
                    ? 'Thử lại kết nối'
                    : 'Vào phòng'}
              </Button>
            )}
          </>
        }
      >
        <div className="ck-connection-status" aria-live="polite">
          <p>
            Bạn:{' '}
            {live.connecting
              ? 'Đang kết nối…'
              : connected
                ? 'Đã kết nối media'
                : 'Chưa kết nối media'}
          </p>
          <p>
            Bạn luyện:{' '}
            {media?.room.remoteParticipants.size
              ? 'Đã kết nối media'
              : 'Đang chờ kết nối'}
          </p>
          {connected && (
            <p>Chờ máy chủ xác nhận đủ hai người trước khi bắt đầu.</p>
          )}
        </div>
        {canPreview && (
          <div className="ck-camera-preview">
            <LocalCameraPreview {...preview.devices.camera} />
            <div className="ck-camera-preview__controls">
              {roomDevices.map(([device, name, onIcon, offIcon]) => {
                const { track, pending } = preview.devices[device];
                return (
                  <Button
                    key={device}
                    appearance="sticker"
                    variant={track ? 'primary' : 'secondary'}
                    size="compact"
                    leadingIcon={<Icon name={track ? onIcon : offIcon} />}
                    loading={pending}
                    aria-pressed={!!track}
                    onClick={() => void preview.toggle(device)}
                  >
                    {name}
                  </Button>
                );
              })}
            </div>
            <small className="ck-camera-preview__hint">
              Thiết bị đã bật sẽ được dùng khi bạn vào phòng.
            </small>
          </div>
        )}
        {[
          live.error,
          live.mediaError,
          preview.devices.camera.error,
          preview.devices.microphone.error,
          ...(media?.deviceErrors.values() ?? []),
        ]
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
          partnerName="bạn luyện"
        />
      )}
    </section>
  );
}
