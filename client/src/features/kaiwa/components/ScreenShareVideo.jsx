import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '../../../components/ui/controls.jsx';

/** @param {{title: string, track?: import('livekit-client').VideoTrack, children?: import('react').ReactNode}} props */
export function ScreenShareVideo({ title, track, children }) {
  const figure = useRef(/** @type {HTMLElement|null} */ (null));
  const video = useRef(/** @type {HTMLVideoElement|null} */ (null));
  const [aspectRatio, setAspectRatio] = useState(16 / 9);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');

  useEffect(() => {
    const element = video.current;
    if (!element || !track) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);

  useEffect(() => {
    function updateFullscreen() {
      setFullscreen(document.fullscreenElement === figure.current);
    }
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () =>
      document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);

  /** @param {import('react').SyntheticEvent<HTMLVideoElement>} event */
  function updateAspectRatio(event) {
    const { videoWidth, videoHeight } = event.currentTarget;
    if (videoWidth > 0 && videoHeight > 0) {
      setAspectRatio(videoWidth / videoHeight);
    }
  }

  async function toggleFullscreen() {
    const element = figure.current;
    if (!element) return;
    setFullscreenError('');
    try {
      if (document.fullscreenElement === element)
        await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setFullscreenError('Không thể đổi chế độ toàn màn hình.');
    }
  }

  return (
    <figure
      ref={figure}
      className="ck-share-video"
      aria-label={title}
      style={
        /** @type {import('react').CSSProperties} */ ({
          '--ck-share-aspect': aspectRatio,
        })
      }
    >
      <figcaption>
        <Icon name="screen" size={18} />
        <span className="ck-share-video-title" title={title}>
          {title}
        </span>
        {document.fullscreenEnabled && (
          <Button
            className="ck-share-video-expand"
            variant="ghost"
            size="compact"
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? 'Thu nhỏ' : 'Phóng to'}
          </Button>
        )}
        {fullscreenError && <span role="status">{fullscreenError}</span>}
      </figcaption>
      {track ? (
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={updateAspectRatio}
          onResize={updateAspectRatio}
          aria-label="Nội dung màn hình chia sẻ"
        />
      ) : (
        children
      )}
    </figure>
  );
}
