import {
  ConnectionState,
  createLocalScreenTracks,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import { mediaDeviceError } from './media-device-error.js';

const CHAT_TOPIC = 'chiikaiwa.chat.v1';
const MAX_PACKET_BYTES = 15000;

/** Owns one SDK room; business state remains in the Session API.
 * @param {{sessionId: string, memberKeys: string[], onChange: () => void, onMessage: (message: {id: string, sender: string, text: string}) => void, onSessionUpdate: (version: number) => void, onPresenceChange?: () => void, room?: Room}} options */
export function createMediaRoom({
  sessionId,
  memberKeys,
  onChange,
  onMessage,
  onSessionUpdate,
  onPresenceChange,
  room = new Room(),
}) {
  let disposed = false;
  let captureStopped = false;
  let generation = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const encoder = new TextEncoder();
  /** @type {Set<string>} */
  const pendingDevices = new Set();
  /** @type {Map<string, string>} */
  const deviceErrors = new Map();
  const publishingInputs = new Set(
    /** @type {import('./use-prejoin-media.js').InputTrack[]} */ ([]),
  );
  /** @type {Array<() => void>} */
  const cleanups = [];
  /** @param {keyof import('livekit-client').RoomEventCallbacks} event @param {(...args: any[]) => void} listener */
  function listen(event, listener) {
    room.on(event, listener);
    cleanups.push(() => room.off(event, listener));
  }
  function changed() {
    if (!disposed) onChange();
  }
  if (onPresenceChange) {
    listen(RoomEvent.Reconnected, onPresenceChange);
    listen(RoomEvent.ParticipantConnected, onPresenceChange);
    listen(RoomEvent.ParticipantDisconnected, onPresenceChange);
    listen(RoomEvent.Disconnected, onPresenceChange);
  }
  for (const event of [
    RoomEvent.ConnectionStateChanged,
    RoomEvent.ParticipantConnected,
    RoomEvent.ParticipantDisconnected,
    RoomEvent.ActiveSpeakersChanged,
    RoomEvent.TrackSubscribed,
    RoomEvent.TrackUnsubscribed,
    RoomEvent.TrackMuted,
    RoomEvent.TrackUnmuted,
    RoomEvent.LocalTrackPublished,
    RoomEvent.LocalTrackUnpublished,
    RoomEvent.ParticipantPermissionsChanged,
    RoomEvent.MediaDevicesChanged,
    RoomEvent.AudioPlaybackStatusChanged,
  ])
    listen(event, changed);
  listen(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
    if (disposed || payload.byteLength > MAX_PACKET_BYTES) return;
    try {
      if (!participant && !topic) {
        const notice = JSON.parse(decoder.decode(payload));
        if (
          notice.type === 'session.updated' &&
          notice.sessionId === sessionId &&
          Number.isInteger(notice.version)
        )
          onSessionUpdate(notice.version);
      } else if (
        topic === CHAT_TOPIC &&
        participant &&
        memberKeys.includes(participant.identity)
      ) {
        const message = JSON.parse(decoder.decode(payload));
        if (
          message.sessionId === sessionId &&
          typeof message.id === 'string' &&
          message.id.length <= 100 &&
          typeof message.text === 'string' &&
          message.text.trim()
        )
          onMessage({
            id: `${participant.identity}:${message.id}`,
            sender: participant.identity,
            text: message.text,
          });
      }
    } catch {
      /* Ignore foreign or malformed data packets. */
    }
  });
  function detachTracks() {
    for (const participant of [
      room.localParticipant,
      ...room.remoteParticipants.values(),
    ]) {
      for (const publication of participant.trackPublications.values())
        publication.track?.detach();
    }
  }
  function stopLocalCapture() {
    captureStopped = true;
    for (const track of publishingInputs) track.stop();
    for (const publication of room.localParticipant.trackPublications.values())
      publication.track?.stop();
  }
  return {
    room,
    stopLocalCapture,
    pendingDevices,
    deviceErrors,
    canCaptureScreen: () =>
      typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    canPublishScreen() {
      const permissions = room.localParticipant.permissions;
      return (
        !disposed &&
        !captureStopped &&
        room.state === ConnectionState.Connected &&
        !!permissions?.canPublish &&
        permissions.canPublishSources.includes(
          Track.sourceToProto(Track.Source.ScreenShare),
        )
      );
    },
    async captureScreen() {
      const [track] = await createLocalScreenTracks({ audio: false });
      return /** @type {import('livekit-client').LocalVideoTrack} */ (track);
    },
    /** @param {import('livekit-client').LocalVideoTrack} track */
    publishScreen(track) {
      return room.localParticipant.publishTrack(track);
    },
    /** @param {import('livekit-client').LocalVideoTrack} track */
    async stopScreen(track) {
      track.stop();
      await room.localParticipant.unpublishTrack(track, false);
    },
    /** @param {string} owner */
    screenTrack(owner) {
      const participant =
        owner === room.localParticipant.identity
          ? room.localParticipant
          : room.remoteParticipants.get(owner);
      const publication = participant?.getTrackPublication(
        Track.Source.ScreenShare,
      );
      const track = publication?.videoTrack;
      return !disposed &&
        !publication?.isMuted &&
        track?.mediaStreamTrack.readyState === 'live'
        ? track
        : undefined;
    },
    /** @param {{url: string, token: string}} credentials */
    async connect({ url, token }) {
      const attempt = ++generation;
      await room.connect(url, token);
      if (disposed || attempt !== generation) {
        await room.disconnect(true);
        return;
      }
      if (!memberKeys.includes(room.localParticipant.identity)) {
        await room.disconnect(true);
        throw new Error('Danh tính media không thuộc phiên này.');
      }
      changed();
    },
    /** @param {'microphone'|'camera'} device @param {boolean} enabled @param {import('./use-prejoin-media.js').InputTrack} [prepared] */
    async setDevice(device, enabled, prepared) {
      if (
        disposed ||
        captureStopped ||
        pendingDevices.has(device) ||
        room.state !== ConnectionState.Connected
      ) {
        prepared?.stop();
        return;
      }
      if (prepared) publishingInputs.add(prepared);
      pendingDevices.add(device);
      deviceErrors.delete(device);
      changed();
      try {
        if (prepared) {
          if (prepared.isStopped) throw new Error('Thiết bị đã dừng.');
          await room.localParticipant.publishTrack(prepared, {
            source:
              device === 'camera'
                ? Track.Source.Camera
                : Track.Source.Microphone,
          });
        } else if (device === 'camera')
          await room.localParticipant.setCameraEnabled(enabled);
        else await room.localParticipant.setMicrophoneEnabled(enabled);
        if (disposed) await room.disconnect(true);
        else if (captureStopped) stopLocalCapture();
      } catch (error) {
        prepared?.stop();
        deviceErrors.set(device, mediaDeviceError(error));
      } finally {
        if (prepared) publishingInputs.delete(prepared);
        pendingDevices.delete(device);
        changed();
      }
    },
    /** @param {string} text */
    async send(text) {
      if (disposed || room.state !== ConnectionState.Connected)
        throw new Error('Chưa kết nối chat.');
      if (typeof text !== 'string' || !text.trim())
        throw new Error('Hãy nhập tin nhắn văn bản.');
      const message = { sessionId, id: crypto.randomUUID(), text };
      const payload = encoder.encode(JSON.stringify(message));
      if (payload.byteLength > MAX_PACKET_BYTES)
        throw new Error('Tin nhắn quá dài để gửi qua kênh chat.');
      await room.localParticipant.publishData(payload, {
        reliable: true,
        topic: CHAT_TOPIC,
        destinationIdentities: memberKeys.filter(
          (key) => key !== room.localParticipant.identity,
        ),
      });
      if (!disposed)
        onMessage({
          id: `${room.localParticipant.identity}:${message.id}`,
          sender: room.localParticipant.identity,
          text,
        });
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      generation++;
      cleanups.splice(0).forEach((cleanup) => cleanup());
      for (const track of publishingInputs) track.stop();
      publishingInputs.clear();
      detachTracks();
      await room.disconnect(true);
      deviceErrors.clear();
      pendingDevices.clear();
    },
  };
}
