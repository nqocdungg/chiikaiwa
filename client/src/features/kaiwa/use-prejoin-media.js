import { useEffect, useRef, useState } from 'react';
import {
  createLocalAudioTrack,
  createLocalVideoTrack,
  MediaDeviceFailure,
  TrackEvent,
} from 'livekit-client';

/** @typedef {'microphone'|'camera'} InputDevice */
/** @typedef {import('livekit-client').LocalAudioTrack|import('livekit-client').LocalVideoTrack} InputTrack */
/** @typedef {[InputDevice, InputTrack]} PreparedInput */
/** @typedef {{track?: InputTrack, removeListener?: () => void}} Capture */
/** @typedef {{track?: InputTrack, pending?: boolean, error?: string}} InputState */

const inputs = /** @type {const} */ (['microphone', 'camera']);
/** @type {Record<InputDevice, InputState>} */
const initialState = { microphone: {}, camera: {} };

/** @param {Partial<Record<InputDevice, Capture>>} captures @param {InputDevice} input */
function takeCapture(captures, input) {
  const capture = captures[input];
  delete captures[input];
  capture?.removeListener?.();
  return capture?.track;
}

/** @param {boolean} enabled */
export function usePreJoinMedia(enabled) {
  const [devices, setDevices] = useState(initialState);
  const captures = useRef(
    /** @type {Partial<Record<InputDevice, Capture>>} */ ({}),
  );

  useEffect(() => {
    if (!enabled) return;
    const owned = captures.current;
    return () => {
      for (const input of inputs) takeCapture(owned, input)?.stop();
    };
  }, [enabled]);

  /** @param {InputDevice} input @param {InputState} state */
  function update(input, state) {
    setDevices((previous) => ({ ...previous, [input]: state }));
  }

  /** @param {InputDevice} input */
  async function toggle(input) {
    if (!enabled) return;
    const owned = captures.current;
    if (owned[input]?.track) {
      takeCapture(owned, input)?.stop();
      update(input, {});
      return;
    }
    if (owned[input]) return;

    /** @type {Capture} */
    const capture = {};
    owned[input] = capture;
    update(input, { pending: true });
    const label = input === 'camera' ? 'camera' : 'micrô';
    try {
      const track = await (input === 'camera'
        ? createLocalVideoTrack()
        : createLocalAudioTrack());
      if (owned[input] !== capture) {
        track.stop();
        return;
      }
      function onEnded() {
        if (owned[input] !== capture) return;
        takeCapture(owned, input)?.stop();
        update(input, { error: `Thiết bị ${label} đã dừng. Hãy thử bật lại.` });
      }
      capture.track = track;
      track.on(TrackEvent.Ended, onEnded);
      capture.removeListener = () => track.off(TrackEvent.Ended, onEnded);
      update(input, { track });
    } catch (failure) {
      if (owned[input] !== capture) return;
      takeCapture(owned, input)?.stop();
      const cause = MediaDeviceFailure.getFailure(failure);
      update(input, {
        error:
          cause === MediaDeviceFailure.PermissionDenied
            ? `Trình duyệt từ chối ${label}. Kiểm tra quyền ở thanh địa chỉ.`
            : cause === MediaDeviceFailure.NotFound
              ? `Không tìm thấy ${label}.`
              : `Không mở được ${label}. Kiểm tra thiết bị và thử lại.`,
      });
    }
  }

  function takeTracks() {
    /** @type {PreparedInput[]} */
    const prepared = [];
    for (const input of inputs) {
      const track = takeCapture(captures.current, input);
      if (track && !track.isStopped) prepared.push([input, track]);
    }
    setDevices(initialState);
    return prepared;
  }

  return {
    devices,
    toggle,
    takeTracks,
    stop() {
      for (const [, track] of takeTracks()) track.stop();
    },
  };
}
