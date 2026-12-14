import { useEffect, useRef } from 'react';
import { Icon } from '../../../components/ui/controls.jsx';
import { Avatar } from '../../../components/ui/surfaces.jsx';

/** @param {{name: string, self: boolean, camera: boolean, paused: boolean, microphone: boolean, speaking?: boolean, videoTrack?: import('livekit-client').VideoTrack, audioTrack?: import('livekit-client').AudioTrack}} props */
export function ParticipantVideo({
  name,
  self,
  camera,
  paused,
  microphone,
  speaking = false,
  videoTrack,
  audioTrack,
}) {
  const video = useRef(/** @type {HTMLVideoElement|null} */ (null));
  const audio = useRef(/** @type {HTMLAudioElement|null} */ (null));
  const hasVideo = camera && !!videoTrack;
  const isSpeaking = speaking && microphone && !paused;
  const micLabel = microphone ? 'Micro bật' : 'Micro tắt';
  const cameraLabel = camera ? 'Camera bật' : 'Camera tắt';
  useEffect(() => {
    const element = video.current;
    if (!element || !videoTrack) return;
    videoTrack.attach(element);
    return () => {
      videoTrack.detach(element);
    };
  }, [videoTrack]);
  useEffect(() => {
    const element = audio.current;
    if (self || !element || !audioTrack) return;
    audioTrack.attach(element);
    return () => {
      audioTrack.detach(element);
    };
  }, [audioTrack, self]);
  return (
    <section
      className={`ck-video${self ? ' ck-video--self' : ''}${hasVideo ? ' ck-video--camera' : ''}${isSpeaking ? ' ck-video--speaking' : ''}`}
      aria-label={self ? 'Video của bạn' : `Video của ${name}`}
    >
      <video
        ref={video}
        className="ck-video-stream"
        autoPlay
        playsInline
        muted={self}
        hidden={!hasVideo}
      />
      {!self && <audio ref={audio} autoPlay />}
      {!hasVideo && (
        <div className="ck-participant-placeholder">
          <Avatar name={name} size={64} />
        </div>
      )}
      <div className="ck-participant-details">
        <div className="ck-participant-labels">
          <strong title={name}>{name}</strong>
          {paused && (
            <small className="ck-status--warning">
              {self ? 'Bạn đang kết nối lại' : `Đang chờ ${name} kết nối lại`}
            </small>
          )}
          {!paused && self && <small>Bạn</small>}
          {isSpeaking && <span className="ck-sr-only">Đang nói</span>}
        </div>
        <div className="ck-participant-devices">
          <span role="img" aria-label={micLabel} title={micLabel}>
            <Icon name={microphone ? 'mic' : 'micOff'} size={16} />
          </span>
          <span role="img" aria-label={cameraLabel} title={cameraLabel}>
            <Icon name={camera ? 'camera' : 'cameraOff'} size={16} />
          </span>
        </div>
      </div>
    </section>
  );
}
