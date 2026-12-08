import { useEffect, useRef } from 'react';

/** @param {{track: MediaStreamTrack}} props */
export function MicrophoneLevel({ track }) {
  const meter = useRef(/** @type {HTMLMeterElement|null} */ (null));
  useEffect(() => {
    const element = meter.current;
    if (!element || typeof AudioContext !== 'function') return undefined;
    const context = new AudioContext();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let frame = 0;
    function sample() {
      if (!element) return;
      analyser.getFloatTimeDomainData(samples);
      const energy = samples.reduce(
        (sum, amplitude) => sum + amplitude ** 2,
        0,
      );
      element.value = Math.min(1, Math.sqrt(energy / samples.length) * 5);
      frame = requestAnimationFrame(sample);
    }
    void context.resume().catch(() => {});
    sample();
    return () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      void context.close().catch(() => {});
    };
  }, [track]);

  return (
    <meter
      className="ck-mic-level"
      aria-label="Mức tín hiệu micrô"
      min={0}
      max={1}
      defaultValue={0}
      ref={meter}
    />
  );
}
