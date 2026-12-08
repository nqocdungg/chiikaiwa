import { useEffect, useRef } from 'react';
import { Icon } from '../../../components/ui/controls.jsx';

/** @param {{track?: import('../use-prejoin-media.js').InputTrack, pending?: boolean}} props */
export function LocalCameraPreview({ track, pending }) {
  const video = useRef(/** @type {HTMLVideoElement|null} */ (null));
  useEffect(() => {
    const element = video.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  return (
    <div className="ck-camera-preview__frame">
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        hidden={!track}
        aria-label="Hình ảnh xem trước từ camera"
      />
      {!track && (
        <div className="ck-camera-preview__placeholder" aria-live="polite">
          <Icon name="camera" size={32} />
          <span>{pending ? 'Đang xin quyền camera…' : 'Camera đang tắt'}</span>
        </div>
      )}
    </div>
  );
}
