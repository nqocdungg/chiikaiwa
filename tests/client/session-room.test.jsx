import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectionState,
  createLocalAudioTrack,
  createLocalVideoTrack,
} from 'livekit-client';
import { useSessionRoom } from '../../client/src/features/kaiwa/use-session-room.js';
import {
  claimScreenShare,
  getMediaToken,
  getSession,
  leaveSession,
  releaseScreenShare,
} from '../../client/src/features/kaiwa/session-api.js';
import { createMediaRoom } from '../../client/src/features/kaiwa/media-room.js';
import { api } from '../../client/src/services/api-client.js';
import {
  clearPrivateCache,
  getIdentityEpoch,
} from '../../client/src/services/cache.js';
import { KaiwaRoom } from '../../client/src/features/kaiwa/KaiwaRoom.jsx';
import { ScreenShareVideo } from '../../client/src/features/kaiwa/components/ScreenShareVideo.jsx';
import { RoomPreview } from '../../client/src/demo/RoomPreview.jsx';
import { MemoryRouter } from 'react-router';
import { ApiError } from '../../client/src/services/errors.js';

vi.mock(import('livekit-client'), async (importOriginal) => ({
  ...(await importOriginal()),
  createLocalAudioTrack: vi.fn(),
  createLocalVideoTrack: vi.fn(),
}));
vi.mock('../../client/src/features/kaiwa/session-api.js', () => ({
  claimScreenShare: vi.fn(),
  getSession: vi.fn(),
  getMediaToken: vi.fn(),
  leaveSession: vi.fn(),
  releaseScreenShare: vi.fn(),
}));
vi.mock('../../client/src/features/kaiwa/media-room.js', () => ({
  createMediaRoom: vi.fn(),
}));

/** @type {import('../../client/src/features/kaiwa/session-api.js').Session} */
const preparing = {
  id: 'session-a',
  status: 'preparing',
  version: 1,
  members: [
    { actorKey: 'user:a', displayName: 'Minh Anh' },
    { actorKey: 'user:b', displayName: 'An Nhiên' },
  ],
  activeDurationMs: 0,
  selectionRemainingMs: 60000,
  screenShare: { state: 'idle' },
};
function response(data = preparing) {
  return { data, meta: {}, epoch: getIdentityEpoch() };
}
function deferred() {
  /** @type {(value: any) => void} */
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve: (/** @type {any} */ value) => resolve(value) };
}
function fakeMedia() {
  return {
    room: {
      state: ConnectionState.Connected,
      localParticipant: {
        identity: 'user:a',
        sid: 'local-sid',
        isCameraEnabled: false,
        isMicrophoneEnabled: false,
        getTrackPublication: () => undefined,
      },
      remoteParticipants: new Map(
        /** @type {[string, {sid: string}][]} */ ([]),
      ),
      canPlaybackAudio: true,
    },
    pendingDevices: new Set(),
    deviceErrors: new Map(),
    connect: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn().mockResolvedValue(undefined),
    stopLocalCapture: vi.fn(),
    setDevice: vi.fn(),
    send: vi.fn().mockResolvedValue(undefined),
    canCaptureScreen: vi.fn().mockReturnValue(true),
    canPublishScreen: vi.fn().mockReturnValue(false),
    captureScreen: vi.fn(),
    publishScreen: vi.fn(),
    stopScreen: vi.fn().mockResolvedValue(undefined),
    screenTrack: vi.fn(),
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(getSession).mockImplementation(async () => response());
  vi.mocked(getMediaToken).mockResolvedValue({
    data: { url: 'wss://test.invalid', token: 'test-token', expiresAt: '' },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  vi.mocked(leaveSession).mockImplementation(async () =>
    response({ ...preparing, status: 'ended', version: 2 }),
  );
  vi.mocked(createMediaRoom).mockImplementation(
    () => /** @type {any} */ (fakeMedia()),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('Session lifecycle', () => {
  it('does not treat an SDK connection as an active Session', async () => {
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    await act(async () => {
      await result.current.connect();
    });
    expect(result.current.media).not.toBeNull();
    expect(result.current.session?.status).toBe('preparing');
  });
  it('enables the selected devices only after the SDK room connects', async () => {
    const media = fakeMedia();
    const track = /** @type {any} */ ({ stop: vi.fn() });
    const connecting = deferred();
    media.connect.mockReturnValue(connecting.promise);
    vi.mocked(createMediaRoom).mockReturnValue(/** @type {any} */ (media));
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    await act(async () => {
      void result.current.connect([['microphone', track]]);
    });
    expect(media.connect).toHaveBeenCalledOnce();
    expect(media.setDevice).not.toHaveBeenCalled();
    await act(async () => connecting.resolve(undefined));
    expect(media.setDevice).toHaveBeenCalledExactlyOnceWith(
      'microphone',
      true,
      track,
    );
  });
  it('never connects a media-token response arriving after leave', async () => {
    const token = deferred();
    const track = /** @type {any} */ ({ stop: vi.fn() });
    vi.mocked(getMediaToken).mockReturnValue(token.promise);
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    /** @type {Promise<void>|undefined} */
    let pending;
    await act(async () => {
      pending = result.current.connect([['camera', track]]);
    });
    await act(async () => {
      await result.current.leave();
    });
    expect(track.stop).toHaveBeenCalledOnce();
    await act(async () => {
      token.resolve({
        data: { url: 'wss://test.invalid', token: 'token' },
        epoch: getIdentityEpoch(),
      });
      await pending;
    });
    expect(createMediaRoom).not.toHaveBeenCalled();
    expect(result.current.session?.status).toBe('ended');
  });
  it('stops publishing while the server confirms leave', async () => {
    const media = fakeMedia();
    vi.mocked(createMediaRoom).mockReturnValue(/** @type {any} */ (media));
    const pending = deferred();
    vi.mocked(leaveSession).mockReturnValue(pending.promise);
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    await act(async () => {
      await result.current.connect();
    });
    await act(async () => {
      void result.current.leave();
    });
    expect(media.stopLocalCapture).toHaveBeenCalled();
    expect(media.dispose).not.toHaveBeenCalled();
    expect(result.current.leaving).toBe(true);
    await act(async () =>
      pending.resolve(response({ ...preparing, status: 'ended', version: 2 })),
    );
    expect(result.current.session?.status).toBe('ended');
    expect(media.dispose).toHaveBeenCalled();
  });
  it('never connects a token arriving after server ended or unmount', async () => {
    for (const terminal of ['ended', 'unmount']) {
      const token = deferred();
      vi.mocked(getSession).mockImplementation(async () => response());
      vi.mocked(getMediaToken).mockReturnValue(token.promise);
      const { result, unmount } = renderHook(() => useSessionRoom('session-a'));
      await act(async () => {});
      /** @type {Promise<void>|undefined} */
      let pending;
      await act(async () => {
        pending = result.current.connect();
      });
      if (terminal === 'ended') {
        vi.mocked(getSession).mockImplementation(async () =>
          response({ ...preparing, status: 'ended', version: 2 }),
        );
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2000);
        });
      } else unmount();
      await act(async () => {
        token.resolve({
          data: { url: 'wss://test.invalid', token: 'token' },
          epoch: getIdentityEpoch(),
        });
        await pending;
      });
      expect(createMediaRoom).not.toHaveBeenCalled();
      unmount();
    }
  });
  it('does not overlap Session polling and cleans its timer on unmount', async () => {
    const request = deferred();
    vi.mocked(getSession).mockReturnValue(request.promise);
    const { unmount } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16000);
    });
    expect(getSession).toHaveBeenCalledOnce();
    await act(async () => {
      request.resolve(response());
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(getSession).toHaveBeenCalledTimes(2);
    unmount();
    await vi.advanceTimersByTimeAsync(20000);
    expect(getSession).toHaveBeenCalledTimes(2);
  });
  it('uses 2/4/8/16 second backoff for failed requests', async () => {
    vi.mocked(getSession).mockRejectedValue(new Error('offline'));
    renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    for (const [interval, count] of [
      [2000, 2],
      [4000, 3],
      [8000, 4],
      [16000, 5],
    ]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(interval);
      });
      expect(getSession).toHaveBeenCalledTimes(count);
    }
  });
  it('keeps the same leave idempotency key after an ambiguous failure', async () => {
    vi.mocked(leaveSession).mockRejectedValueOnce(new Error('timeout'));
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    await act(async () => {
      await result.current.leave();
    });
    expect(result.current.leaveError).toBe('timeout');
    await act(async () => {
      await result.current.leave();
    });
    expect(vi.mocked(leaveSession).mock.calls[0][1]).toBe(
      vi.mocked(leaveSession).mock.calls[1][1],
    );
  });
  it('disconnects and wipes chat immediately when identity is invalidated', async () => {
    const media = fakeMedia();
    vi.mocked(createMediaRoom).mockReturnValue(/** @type {any} */ (media));
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    await act(async () => {
      await result.current.connect();
    });
    const options = vi.mocked(createMediaRoom).mock.calls[0][0];
    act(() =>
      options.onMessage({ id: '1', sender: 'user:b', text: 'private' }),
    );
    expect(result.current.messages).toHaveLength(1);
    await act(async () => {
      clearPrivateCache();
    });
    expect(media.dispose).toHaveBeenCalled();
    expect(result.current.messages).toEqual([]);
    expect(result.current.session).toBeNull();
  });
});

describe('Screen sharing lifecycle', () => {
  function capturedScreen() {
    const mediaStreamTrack = Object.assign(new EventTarget(), {
      readyState: 'live',
    });
    return { mediaStreamTrack, stop: vi.fn() };
  }

  async function activeRoom() {
    /** @type {typeof preparing} */
    const active = { ...preparing, status: 'active' };
    const media = fakeMedia();
    media.captureScreen.mockImplementation(async () => capturedScreen());
    media.room.remoteParticipants.set('user:b', { sid: 'partner-sid' });
    vi.mocked(createMediaRoom).mockReturnValue(/** @type {any} */ (media));
    vi.mocked(getSession).mockResolvedValue(response(active));
    const { result } = renderHook(() => useSessionRoom(active.id));
    await act(async () => {});
    await act(async () => result.current.connect());
    const { onChange } = vi.mocked(createMediaRoom).mock.calls[0][0];
    return { active, media, result, onChange };
  }

  it('opens the picker immediately and waits for both grants before publishing', async () => {
    const { active, media, result, onChange } = await activeRoom();
    /** @type {typeof preparing} */
    const granting = {
      ...active,
      version: 2,
      screenShare: { state: 'granting', ownerKey: 'user:a' },
    };
    /** @type {typeof preparing} */
    const granted = {
      ...granting,
      version: 3,
      screenShare: { state: 'active', ownerKey: 'user:a' },
    };
    const picker = deferred();
    const track = capturedScreen();
    media.captureScreen.mockReturnValue(picker.promise);
    media.publishScreen.mockImplementation(async () =>
      media.screenTrack.mockReturnValue(track),
    );
    vi.mocked(claimScreenShare).mockResolvedValue(response(granting));
    act(() => {
      void result.current.claimScreen();
      void result.current.claimScreen();
      expect(media.captureScreen).toHaveBeenCalledOnce();
      expect(claimScreenShare).not.toHaveBeenCalled();
    });
    await act(async () => vi.advanceTimersByTimeAsync(16000));
    expect(claimScreenShare).not.toHaveBeenCalled();
    await act(async () => picker.resolve(track));
    expect(claimScreenShare).toHaveBeenCalledWith(
      active.id,
      active.version,
      expect.any(String),
      expect.any(AbortSignal),
    );
    vi.mocked(getSession).mockResolvedValue(response(granted));
    await act(async () => result.current.refresh());
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(result.current.screenShare.action).toBeNull();
    expect(result.current.screenShare.video).toBeUndefined();

    media.canPublishScreen.mockReturnValue(true);
    await act(async () => onChange());
    expect(media.publishScreen).toHaveBeenCalledWith(track);
    expect(result.current.screenShare.video).toEqual({
      ownerKey: 'user:a',
      track,
    });

    vi.mocked(releaseScreenShare).mockResolvedValue(
      response({
        ...granted,
        version: 4,
        screenShare: { state: 'revoking', ownerKey: 'user:a' },
      }),
    );
    await act(async () => {
      track.mediaStreamTrack.readyState = 'ended';
      track.mediaStreamTrack.dispatchEvent(new Event('ended'));
      onChange();
    });
    expect(media.stopScreen).toHaveBeenCalledWith(track);
    expect(releaseScreenShare).toHaveBeenCalledOnce();
    expect(result.current.screenShare.video).toBeUndefined();
    expect(result.current.screenShare.status).toContain('Đang trả quyền');
    expect(result.current.screenShare.action).toBeNull();
    vi.mocked(getSession).mockResolvedValue(
      response({ ...active, version: 5 }),
    );
    await act(async () => result.current.refresh());
    expect(result.current.screenShare.action).toBe('claim');
  });

  it('does not acquire or publish a share when the picker is cancelled', async () => {
    const { media, result } = await activeRoom();
    media.captureScreen.mockRejectedValue(
      new DOMException('denied', 'NotAllowedError'),
    );
    await act(async () => result.current.claimScreen());
    expect(claimScreenShare).not.toHaveBeenCalled();
    expect(releaseScreenShare).not.toHaveBeenCalled();
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(result.current.screenShare.error).toMatch(/hủy hoặc.*từ chối/u);
    expect(result.current.screenShare.video).toBeUndefined();
  });

  it('discards a picker result after the participant disconnects', async () => {
    const { media, result, onChange } = await activeRoom();
    const picker = deferred();
    media.captureScreen.mockReturnValue(picker.promise);
    act(() => {
      void result.current.claimScreen();
    });
    media.room.remoteParticipants.clear();
    act(onChange);
    const track = capturedScreen();
    await act(async () => picker.resolve(track));
    expect(track.stop).toHaveBeenCalledOnce();
    expect(claimScreenShare).not.toHaveBeenCalled();
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(result.current.screenShare.video).toBeUndefined();
  });

  it('discards capture and never publishes a grant that arrives after reconnecting', async () => {
    const { active, media, result, onChange } = await activeRoom();
    const pending = deferred();
    vi.mocked(claimScreenShare).mockReturnValue(pending.promise);
    await act(async () => {
      void result.current.claimScreen();
    });
    expect(claimScreenShare).toHaveBeenCalledOnce();
    media.room.remoteParticipants.clear();
    act(onChange);
    media.room.remoteParticipants.set('user:b', {
      sid: 'different-partner-sid',
    });
    media.canPublishScreen.mockReturnValue(true);
    act(onChange);
    await act(async () =>
      pending.resolve(
        response({
          ...active,
          version: 2,
          screenShare: { state: 'active', ownerKey: 'user:a' },
        }),
      ),
    );
    expect(result.current.screenShare.action).toBeNull();
    expect(media.captureScreen).toHaveBeenCalledOnce();
    expect(media.stopScreen).toHaveBeenCalledOnce();
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(result.current.screenShare.video).toBeUndefined();
  });

  it('retains the claim key on retry and stops capture when a competing owner wins', async () => {
    const { active, media, result } = await activeRoom();
    vi.mocked(claimScreenShare).mockRejectedValueOnce(
      new ApiError({
        status: 408,
        code: 'TIMEOUT',
        message: 'Hết thời gian chờ.',
      }),
    );
    await act(async () => result.current.claimScreen());
    vi.mocked(claimScreenShare).mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: 'SCREEN_SHARE_BUSY',
        message: 'Quyền đang được giữ.',
      }),
    );
    vi.mocked(getSession).mockResolvedValue(
      response({
        ...active,
        version: 2,
        screenShare: { state: 'granting', ownerKey: 'user:b' },
      }),
    );
    await act(async () => result.current.claimScreen());
    const [first, retry] = vi.mocked(claimScreenShare).mock.calls;
    expect(retry).toEqual(first);
    expect(media.captureScreen).toHaveBeenCalledTimes(2);
    expect(media.stopScreen).toHaveBeenCalledTimes(2);
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(result.current.screenShare.error).toContain(
      'Quyền chia sẻ đã được giữ',
    );
    expect(result.current.screenShare.action).toBeNull();
  });

  it('releases a claim that finishes after the browser stops capture', async () => {
    const { active, media, result } = await activeRoom();
    const pending = deferred();
    const track = capturedScreen();
    media.captureScreen.mockResolvedValue(track);
    media.canPublishScreen.mockReturnValue(true);
    vi.mocked(claimScreenShare).mockReturnValue(pending.promise);
    vi.mocked(releaseScreenShare).mockResolvedValue(
      response({ ...active, version: 3 }),
    );
    await act(async () => {
      void result.current.claimScreen();
    });
    expect(claimScreenShare).toHaveBeenCalledOnce();
    act(() => {
      track.mediaStreamTrack.readyState = 'ended';
      track.mediaStreamTrack.dispatchEvent(new Event('ended'));
    });
    expect(media.stopScreen).toHaveBeenCalledWith(track);
    await act(async () =>
      pending.resolve(
        response({
          ...active,
          version: 2,
          screenShare: { state: 'active', ownerKey: 'user:a' },
        }),
      ),
    );
    expect(media.publishScreen).not.toHaveBeenCalled();
    expect(releaseScreenShare).toHaveBeenCalledOnce();
    expect(result.current.screenShare.video).toBeUndefined();
  });

  it('uses a new intent after the server observes idle at a newer version', async () => {
    const { active, result } = await activeRoom();
    vi.mocked(claimScreenShare).mockRejectedValueOnce(
      new ApiError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Chưa cấp được quyền.',
      }),
    );
    vi.mocked(getSession).mockResolvedValue(
      response({ ...active, version: 4 }),
    );
    await act(async () => result.current.claimScreen());
    vi.mocked(claimScreenShare).mockResolvedValue(
      response({
        ...active,
        version: 5,
        screenShare: { state: 'active', ownerKey: 'user:a' },
      }),
    );
    expect(result.current.screenShare.action).toBe('claim');
    await act(async () => result.current.claimScreen());
    const [first, next] = vi.mocked(claimScreenShare).mock.calls;
    expect(next[1]).toBe(4);
    expect(next[2]).not.toBe(first[2]);
  });

  it('shows a partner share only after receiving the matching track', async () => {
    const { active, media, result, onChange } = await activeRoom();
    vi.mocked(getSession).mockResolvedValue(
      response({
        ...active,
        version: 2,
        screenShare: { state: 'active', ownerKey: 'user:b' },
      }),
    );
    await act(async () => result.current.refresh());
    expect(result.current.screenShare.action).toBeNull();
    expect(result.current.screenShare.video).toBeUndefined();
    const track = {};
    media.screenTrack.mockReturnValue(track);
    act(onChange);
    expect(media.screenTrack).toHaveBeenLastCalledWith('user:b');
    expect(result.current.screenShare.video).toEqual({
      ownerKey: 'user:b',
      track,
    });
    media.screenTrack.mockReturnValue(undefined);
    act(onChange);
    expect(result.current.screenShare.video).toBeUndefined();
  });
});

describe('Screen sharing preview', () => {
  it('simulates one-click sharing while keeping role, chat and leave available', () => {
    render(
      <MemoryRouter initialEntries={['/__dev/room?state=share']}>
        <RoomPreview />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ màn hình' }));
    expect(
      screen.getByRole('figure', { name: 'Bạn đang chia sẻ' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Gọi món tại quán cà phê' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Chat/u }));
    expect(screen.getByLabelText('Tin nhắn')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rời phòng' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Dừng chia sẻ' }));
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.getByLabelText('Tin nhắn')).toBeVisible();
    expect(claimScreenShare).not.toHaveBeenCalled();
    expect(createMediaRoom).not.toHaveBeenCalled();
  });
});

describe('Screen share video', () => {
  it('opens and exits fullscreen on the share figure', async () => {
    const doc = globalThis.document;
    const properties = [
      'fullscreenEnabled',
      'fullscreenElement',
      'exitFullscreen',
    ];
    const original = properties.map((name) =>
      Object.getOwnPropertyDescriptor(doc, name),
    );
    /** @type {HTMLElement|null} */
    let fullscreenElement = null;
    const exitFullscreen = vi.fn(async () => {
      fullscreenElement = null;
      doc.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperties(doc, {
      fullscreenEnabled: { configurable: true, value: true },
      fullscreenElement: {
        configurable: true,
        get: () => fullscreenElement,
      },
      exitFullscreen: { configurable: true, value: exitFullscreen },
    });
    try {
      render(
        <ScreenShareVideo title="Bạn đang chia sẻ">
          Màn hình mẫu
        </ScreenShareVideo>,
      );
      const figure = screen.getByRole('figure');
      const requestFullscreen = vi.fn(async () => {
        fullscreenElement = figure;
        doc.dispatchEvent(new Event('fullscreenchange'));
      });
      Object.defineProperty(figure, 'requestFullscreen', {
        value: requestFullscreen,
      });
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Phóng to' })),
      );
      expect(requestFullscreen).toHaveBeenCalledOnce();
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ' })),
      );
      expect(exitFullscreen).toHaveBeenCalledOnce();
      expect(screen.getByRole('button', { name: 'Phóng to' })).toBeVisible();
    } finally {
      properties.forEach((name, index) => {
        const descriptor = original[index];
        if (descriptor) Object.defineProperty(doc, name, descriptor);
        else Reflect.deleteProperty(doc, name);
      });
    }
  });

  it('fits the latest video dimensions when the shared window resizes', () => {
    const track = /** @type {any} */ ({ attach: vi.fn(), detach: vi.fn() });
    const { unmount } = render(
      <ScreenShareVideo title="Bạn đang chia sẻ" track={track} />,
    );
    const figure = screen.getByRole('figure');
    const video = screen.getByLabelText('Nội dung màn hình chia sẻ');
    Object.defineProperties(video, {
      videoWidth: { configurable: true, value: 2560 },
      videoHeight: { configurable: true, value: 1080 },
    });
    fireEvent.loadedMetadata(video);
    expect(figure.style.getPropertyValue('--ck-share-aspect')).toBe(
      String(2560 / 1080),
    );
    Object.defineProperties(video, {
      videoWidth: { value: 1080 },
      videoHeight: { value: 1920 },
    });
    fireEvent.resize(video);
    expect(figure.style.getPropertyValue('--ck-share-aspect')).toBe('0.5625');
    unmount();
    expect(track.detach).toHaveBeenCalledWith(video);
  });
});

/** @param {Partial<ReturnType<typeof useSessionRoom>>} [overrides] */
function renderRoom(overrides = {}) {
  const media = fakeMedia();
  const live = {
    session: { ...preparing, status: /** @type {'active'} */ ('active') },
    messages: [],
    media: /** @type {any} */ (media),
    error: '',
    mediaError: '',
    connecting: false,
    connectionStep:
      /** @type {ReturnType<typeof useSessionRoom>['connectionStep']} */ (null),
    leaving: false,
    accessDenied: false,
    screenShare: { action: null },
    claimScreen: vi.fn(),
    stopScreen: vi.fn(),
    accessStatus: null,
    connect: vi.fn(),
    leave: vi.fn(),
    refresh: vi.fn(),
    ...overrides,
  };
  const props = {
    initialStage: /** @type {'selecting'} */ ('selecting'),
    initialPanel: null,
    longContent: false,
    initialNoteError: false,
    showDemoTools: false,
    onHome: vi.fn(),
    live,
  };
  const view = render(<KaiwaRoom {...props} />);
  return { live, media, props, ...view };
}

function fakeCamera() {
  return /** @type {any} */ ({
    attach: vi.fn(),
    detach: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    stop: vi.fn(),
  });
}

describe('Camera preview before entering the room', () => {
  it('passes the microphone and camera choices to the join action', async () => {
    const { live } = renderRoom({ session: preparing, media: null });
    const mic = screen.getByRole('switch', { name: 'Micrô' });
    const audio = fakeCamera();
    const camera = fakeCamera();
    vi.mocked(createLocalAudioTrack).mockResolvedValue(audio);
    vi.mocked(createLocalVideoTrack).mockResolvedValue(camera);
    expect(mic).not.toBeChecked();
    await act(async () => fireEvent.click(mic));
    expect(createLocalAudioTrack).toHaveBeenCalledOnce();
    expect(mic).toBeChecked();
    fireEvent.click(mic);
    expect(audio.stop).toHaveBeenCalledOnce();
    expect(mic).not.toBeChecked();
    const replacement = fakeCamera();
    vi.mocked(createLocalAudioTrack).mockResolvedValue(replacement);
    await act(async () => fireEvent.click(mic));
    await act(async () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Máy ảnh' })),
    );
    expect(live.connect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Vào phòng' }));
    expect(live.connect).toHaveBeenCalledExactlyOnceWith([
      ['microphone', replacement],
      ['camera', camera],
    ]);
    expect(replacement.stop).not.toHaveBeenCalled();
    expect(camera.stop).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'preserves camera selected=%s after joining in the room preview',
    async (selected) => {
      vi.mocked(createLocalVideoTrack).mockResolvedValue(fakeCamera());
      render(
        <MemoryRouter initialEntries={['/__dev/room?state=preparing']}>
          <RoomPreview />
        </MemoryRouter>,
      );
      const camera = screen.getByRole('switch', { name: 'Máy ảnh' });
      await act(async () => fireEvent.click(camera));
      if (!selected) fireEvent.click(camera);
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Vào phòng' })),
      );
      expect(screen.queryByText('Sẵn sàng vào phòng?')).toBeNull();
      expect(screen.getByRole('button', { name: 'Camera' })).toHaveAttribute(
        'aria-pressed',
        String(selected),
      );
    },
  );

  it('opens camera on demand without requesting room media and releases it when turned off', async () => {
    const { live } = renderRoom({ session: preparing, media: null });
    const track = fakeCamera();
    vi.mocked(createLocalVideoTrack).mockResolvedValue(track);
    expect(createLocalVideoTrack).not.toHaveBeenCalled();

    await act(async () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Máy ảnh' })),
    );
    const video = screen.getByLabelText('Hình ảnh xem trước từ camera');
    expect(video).toBeVisible();
    expect(track.attach).toHaveBeenCalledWith(video);
    expect(live.connect).not.toHaveBeenCalled();
    expect(getMediaToken).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('switch', { name: 'Máy ảnh' }));
    expect(screen.getByRole('switch', { name: 'Máy ảnh' })).not.toBeChecked();
    expect(video).not.toBeVisible();
    expect(track.detach).toHaveBeenCalledWith(video);
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('releases an enabled microphone if access to the room is lost', async () => {
    const { props, live, rerender } = renderRoom({
      session: preparing,
      media: null,
    });
    const track = fakeCamera();
    vi.mocked(createLocalAudioTrack).mockResolvedValue(track);
    await act(async () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Micrô' })),
    );
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...live, session: null, accessDenied: true }}
      />,
    );
    expect(track.stop).toHaveBeenCalledOnce();
    expect(screen.queryByRole('switch', { name: 'Micrô' })).toBeNull();
  });

  it('stops a pending camera track when the user continues into the room', async () => {
    const pending = deferred();
    vi.mocked(createLocalVideoTrack).mockReturnValue(pending.promise);
    render(
      <MemoryRouter initialEntries={['/__dev/room?state=preparing']}>
        <RoomPreview />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Máy ảnh' }));
    expect(createLocalVideoTrack).toHaveBeenCalledOnce();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Vào phòng' })),
    );
    expect(screen.queryByText('Sẵn sàng vào phòng?')).toBeNull();
    const track = fakeCamera();
    await act(async () => pending.resolve(track));
    expect(track.attach).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it.each([
    { name: 'Máy ảnh', label: 'camera', createTrack: createLocalVideoTrack },
    { name: 'Micrô', label: 'micrô', createTrack: createLocalAudioTrack },
  ])(
    'reports denied $name permission before joining',
    async ({ name, label, createTrack }) => {
      const { live } = renderRoom({ session: preparing, media: null });
      vi.mocked(createTrack).mockRejectedValue(
        new DOMException('denied', 'NotAllowedError'),
      );
      await act(async () =>
        fireEvent.click(screen.getByRole('switch', { name })),
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        `Trình duyệt từ chối ${label}`,
      );
      const join = screen.getByRole('button', {
        name: 'Vào phòng',
      });
      expect(join).toBeEnabled();
      fireEvent.click(join);
      expect(live.connect).toHaveBeenCalledExactlyOnceWith([]);
    },
  );
});

describe('Connected room UI', () => {
  it('keeps the claim control in the heading and sends a single claim for the current version', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue(response());
    const session = {
      ...preparing,
      status: /** @type {const} */ ('active'),
      controllerKey: 'user:b',
    };
    const { props, live, media, rerender } = renderRoom({ session });
    media.room.remoteParticipants.set('user:b', {
      ...media.room.localParticipant,
      sid: 'partner-sid',
    });
    rerender(<KaiwaRoom {...props} />);
    const heading = screen.getByRole('heading', { name: 'Chọn bộ hội thoại' });
    const header = /** @type {HTMLElement|null} */ (
      heading.closest('.ck-scenario-header')
    );
    if (!header) throw new Error('Missing scenario header');
    expect(within(header).getByText('An Nhiên đang điều khiển')).toBeVisible();
    const claim = within(header).getByRole('button', {
      name: 'Lấy quyền điều khiển',
    });
    expect(claim).toBeEnabled();
    expect(
      within(screen.getByLabelText('Nội dung tình huống')).queryByRole(
        'button',
        { name: 'Lấy quyền điều khiển' },
      ),
    ).toBeNull();
    await act(async () => fireEvent.click(claim));
    expect(post).toHaveBeenCalledWith(
      '/sessions/session-a/control/claim',
      { expectedVersion: session.version },
      expect.anything(),
    );
    expect(post).toHaveBeenCalledTimes(1);
    rerender(
      <KaiwaRoom
        {...props}
        live={{
          ...live,
          session: {
            ...session,
            deckVersionId: 'deck',
            currentCard: {
              id: 'card',
              title: '店',
              context: '店内',
              objective: '注文',
              myRole: '店員',
            },
          },
        }}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Lấy quyền điều khiển' }),
    ).toBeNull();
    expect(screen.queryByText('An Nhiên đang điều khiển')).toBeNull();
    const actions = screen.getByRole('group', { name: 'Thao tác tình huống' });
    const skip = within(actions).getByRole('button', {
      name: 'Bỏ qua tình huống',
    });
    expect(skip).toBeEnabled();
    await act(async () => fireEvent.click(skip));
    expect(post).toHaveBeenLastCalledWith(
      '/sessions/session-a/actions',
      { expectedVersion: session.version, kind: 'skip', cardId: 'card' },
      expect.anything(),
    );
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...live, session: { ...session, controllerKey: 'user:a' } }}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Lấy quyền điều khiển' }),
    ).toBeNull();
  });

  it('shows the selection reminder once and restores the selection clock after a draw timeout', () => {
    const session = {
      ...preparing,
      status: /** @type {const} */ ('active'),
      selectionRemainingMs: 600_000,
      selectionReminderDue: true,
    };
    const { props, live, rerender } = renderRoom({ session });
    const reminder = screen.getByRole('dialog', { name: 'Chọn bộ hội thoại' });
    fireEvent.click(within(reminder).getByRole('button', { name: 'Đã hiểu' }));
    rerender(
      <KaiwaRoom
        {...props}
        live={{
          ...live,
          session: {
            ...session,
            selectionReminderDue: false,
            deckVersionId: 'deck',
            firstDrawRemainingMs: 60_000,
            slots: [{ slot: 0, status: 'faceDown' }],
          },
        }}
      />,
    );
    expect(screen.getByText('Còn 60 giây bốc lá đầu')).toBeVisible();
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...live, session: { ...session, firstDrawExpired: true } }}
      />,
    );
    expect(screen.getByText('Còn 10:00 chọn bộ')).toBeVisible();
    expect(screen.getByText(/Chưa có thẻ nào được bốc/u)).toBeVisible();
    expect(
      screen.queryByRole('dialog', { name: 'Chọn bộ hội thoại' }),
    ).toBeNull();
  });
  it('filters only decks returned by the session API without another request', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        items: [
          { title: 'Bộ sơ cấp', level: 'N5', versionId: 'a', scenarioCount: 3 },
          {
            title: 'Bộ nâng cao',
            level: 'N1',
            versionId: 'b',
            scenarioCount: 4,
          },
        ],
        nextCursor: null,
      },
      epoch: getIdentityEpoch(),
      meta: {},
    });
    try {
      renderRoom();
      await act(async () => {});
      expect(screen.getByText('Bộ sơ cấp')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: /^N1$/u }));
      expect(screen.queryByText('Bộ sơ cấp')).toBeNull();
      expect(screen.getByText('Bộ nâng cao')).toBeDefined();
      expect(get).toHaveBeenCalledTimes(1);
    } finally {
      get.mockRestore();
    }
  });

  it('places call controls in the footer and keeps their actions available', () => {
    const { media } = renderRoom();
    const footer = within(screen.getByRole('contentinfo'));
    fireEvent.click(footer.getByRole('button', { name: 'Micro' }));
    fireEvent.click(footer.getByRole('button', { name: 'Camera' }));
    expect(media.setDevice).toHaveBeenCalledWith('microphone', true);
    expect(media.setDevice).toHaveBeenCalledWith('camera', true);
    expect(
      footer
        .getByRole('button', { name: 'Chia sẻ màn hình' })
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(footer.getByRole('button', { name: 'Rời phòng' }));
    expect(
      screen.getByRole('dialog', { name: 'Rời phòng cho cả hai?' }),
    ).toBeDefined();
  });

  it('shows both device states and highlights only an unmuted connected speaker', () => {
    const media = fakeMedia();
    const partner = {
      ...media.room.localParticipant,
      identity: 'user:b',
      isMicrophoneEnabled: true,
      isSpeaking: true,
    };
    media.room.remoteParticipants.set('user:b', partner);
    const { props, rerender } = renderRoom({
      media: /** @type {any} */ (media),
    });
    const ownTile = screen.getByRole('region', { name: 'Video của bạn' });
    const partnerTile = screen.getByRole('region', {
      name: 'Video của An Nhiên',
    });
    expect(within(ownTile).getByLabelText('Micro tắt')).toBeDefined();
    expect(within(ownTile).getByLabelText('Camera tắt')).toBeDefined();
    expect(within(partnerTile).getByLabelText('Micro bật')).toBeDefined();
    expect(within(partnerTile).getByText('Đang nói')).toBeDefined();
    expect(within(ownTile).queryByText('Đang nói')).toBeNull();
    partner.isMicrophoneEnabled = false;
    rerender(<KaiwaRoom {...props} />);
    expect(within(partnerTile).queryByText('Đang nói')).toBeNull();
  });

  it('uses one connection or leave dialog and restores body scroll after exit', () => {
    const overflow = globalThis.document.body.style.overflow;
    const { unmount } = renderRoom({ session: preparing, media: null });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy và rời phiên' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      screen.getByRole('dialog', { name: 'Rời phòng cho cả hai?' }),
    ).toBeDefined();
    unmount();
    expect(globalThis.document.body.style.overflow).toBe(overflow);
  });
  it('shows only local reconnection when remote participants are cached', () => {
    const media = fakeMedia();
    media.room.state = ConnectionState.Reconnecting;
    media.room.remoteParticipants.set('user:b', media.room.localParticipant);
    renderRoom({
      media: /** @type {any} */ (media),
      session: { ...preparing, status: 'reconnecting' },
    });
    expect(screen.getByText('Bạn đang kết nối lại')).toBeDefined();
    expect(screen.queryByText(/Thao tác chung tạm dừng/u)).toBeNull();
    expect(screen.queryByText('Đang chờ An Nhiên kết nối lại')).toBeNull();
    expect(screen.queryByText('Đã kết nối')).toBeNull();
  });
  it('hides connection recovery notice after the server ends the session', () => {
    renderRoom({
      session: { ...preparing, status: 'ended', endReason: 'left' },
      media: null,
    });
    expect(screen.queryByText(/Đang chờ phục hồi kết nối/u)).toBeNull();
  });
  it('keeps an entered room out of prejoin while terminal state is being read', () => {
    const { props, rerender } = renderRoom();
    rerender(<KaiwaRoom {...props} live={{ ...props.live, media: null }} />);
    expect(
      screen.queryByRole('dialog', { name: 'Sẵn sàng vào phòng?' }),
    ).toBeNull();
  });
  it('keeps the remote tile and waits for server confirmation before showing recovery', () => {
    const { props, rerender } = renderRoom({
      media: /** @type {any} */ (fakeMedia()),
      session: { ...preparing, status: 'active' },
    });
    expect(screen.getByRole('region', { name: 'Video của bạn' })).toBeDefined();
    expect(
      screen.getByRole('region', { name: 'Video của An Nhiên' }),
    ).toBeDefined();
    expect(screen.queryByText('Đang chờ An Nhiên kết nối lại')).toBeNull();
    rerender(
      <KaiwaRoom
        {...props}
        live={{
          ...props.live,
          session: { ...preparing, status: 'reconnecting' },
        }}
      />,
    );
    expect(screen.getByText('Đang chờ An Nhiên kết nối lại')).toBeDefined();
    expect(screen.queryByText(/Thao tác chung tạm dừng/u)).toBeNull();
  });
  it('does not show deck selection heading or countdown when Session already has a card', () => {
    renderRoom({
      session: {
        ...preparing,
        status: 'active',
        deckVersionId: 'deck-a',
        currentCard: {
          title: 'Tình huống thật',
          context: 'Bối cảnh',
          objective: 'Mục tiêu',
          myRole: 'Vai của tôi',
        },
      },
    });
    expect(
      screen.getByRole('heading', { name: 'Tình huống thật' }),
    ).toBeDefined();
    expect(
      screen.queryByRole('heading', { name: 'Chọn bộ hội thoại' }),
    ).toBeNull();
    expect(screen.queryByText(/giây chọn bộ/u)).toBeNull();
  });
  it('shows preparing and permission failures without inventing partner readiness', () => {
    renderRoom({
      session: preparing,
      media: null,
      mediaError: 'Không cấp được quyền media.',
    });
    expect(screen.getByText('Sẵn sàng vào phòng?')).toBeDefined();
    expect(screen.getByRole('alert').textContent).toBe(
      'Không cấp được quyền media.',
    );
    expect(screen.queryByText('Đang chờ An Nhiên vào phòng')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Thử lại kết nối' }),
    ).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Hủy và rời phiên' }),
    ).toBeDefined();
  });
  it('distinguishes waiting for the partner from server confirmation', () => {
    const { media, props, rerender } = renderRoom({ session: preparing });
    expect(screen.getByRole('status').textContent).toBe(
      'Đang chờ An Nhiên vào phòng',
    );
    media.room.remoteParticipants.set('user:b', media.room.localParticipant);
    rerender(<KaiwaRoom {...props} />);
    expect(screen.getByRole('status').textContent).toBe(
      'Đang xác nhận hai người đã kết nối',
    );
  });
  it('renders chat markup as text and a visible new-message indicator', () => {
    const text = '<script>alert(1)</script>';
    renderRoom({ messages: [{ id: '1', sender: 'user:b', text }] });
    expect(screen.getByText('Mới')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Chat · tin mới' }));
    expect(screen.getByText(text)).toBeDefined();
    expect(globalThis.document.querySelector('.ck-chat-log script')).toBeNull();
  });
  it('retains a chat draft across panel switches and protects pending sends', async () => {
    const { media } = renderRoom();
    const pending = deferred();
    media.send.mockReturnValue(pending.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    fireEvent.change(screen.getByLabelText('Tin nhắn'), {
      target: { value: 'こんにちは' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chú' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
    expect(
      /** @type {HTMLTextAreaElement} */ (screen.getByLabelText('Tin nhắn'))
        .value,
    ).toBe('こんにちは');
    expect(
      /** @type {HTMLButtonElement} */ (
        screen.getByRole('button', { name: 'Đang gửi…' })
      ).disabled,
    ).toBe(true);
    await act(async () => {
      pending.resolve(undefined);
    });
    expect(
      /** @type {HTMLTextAreaElement} */ (screen.getByLabelText('Tin nhắn'))
        .value,
    ).toBe('');
    expect(media.send).toHaveBeenCalledOnce();
  });
  it('provides an exit when Session permission is lost', () => {
    const { props } = renderRoom({
      session: null,
      accessDenied: true,
      error: 'Không có quyền.',
    });
    expect(screen.getByText('Không truy cập được phiên')).toBeDefined();
    expect(
      screen.queryByRole('button', { name: 'Thử tải lại trạng thái' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Về trang chủ' }));
    expect(props.onHome).toHaveBeenCalledOnce();
  });
});

describe('Vite UI preview', () => {
  it('previews the room without injecting sample decks into the catalog', () => {
    render(
      <MemoryRouter initialEntries={['/__dev/room?state=chat']}>
        <RoomPreview />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Phòng Kaiwa' })).toBeDefined();
    expect(screen.queryByText('N5–N4')).toBeNull();
    expect(
      screen.getByText('Vào phòng thật để xem bộ hội thoại đã xuất bản.'),
    ).toBeDefined();
    expect(screen.getByText('よろしくお願いします！')).toBeDefined();
    expect(getSession).not.toHaveBeenCalled();
    expect(createMediaRoom).not.toHaveBeenCalled();
  });
});

it('locks drawing immediately when the partner transport is absent while the server is still active', () => {
  renderRoom({
    session: {
      ...preparing,
      status: 'active',
      controllerKey: 'user:a',
      deckVersionId: 'deck',
      slots: [{ slot: 4, status: 'faceDown' }],
    },
  });
  expect(
    screen.getByRole('button', { name: 'Bốc lá 5' }).hasAttribute('disabled'),
  ).toBe(true);
});

describe('Pre-join device check', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the camera preview in the same dialog while requesting the ticket', async () => {
    const track = fakeCamera();
    vi.mocked(createLocalVideoTrack).mockResolvedValue(track);
    const { props, rerender } = renderRoom({ session: preparing, media: null });
    await act(async () =>
      fireEvent.click(screen.getByRole('switch', { name: 'Máy ảnh' })),
    );
    const dialog = screen.getByRole('dialog');
    const camera = screen.getByLabelText('Hình ảnh xem trước từ camera');
    const logo = dialog.querySelector('.ck-join-progress img');
    expect(logo?.getAttribute('src')).toContain('chii-logo.svg');
    fireEvent.click(screen.getByRole('button', { name: 'Vào phòng' }));
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...props.live, connecting: true, connectionStep: 'token' }}
      />,
    );
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(screen.getByLabelText('Hình ảnh xem trước từ camera')).toBe(camera);
    expect(screen.getByRole('status').textContent).toBe(
      'Đang xin vé vào phòng',
    );
    expect(screen.getByRole('status').querySelector('img')).toBe(logo);
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('publishes only selected devices after the SDK connects', async () => {
    const connection = deferred();
    const devices = deferred();
    const track = fakeCamera();
    const media = fakeMedia();
    media.connect.mockReturnValue(connection.promise);
    media.setDevice.mockReturnValue(devices.promise);
    vi.mocked(createMediaRoom).mockReturnValue(/** @type {any} */ (media));
    const { result } = renderHook(() => useSessionRoom('session-a'));
    await act(async () => {});
    /** @type {Promise<void>|undefined} */
    let joining;
    await act(async () => {
      joining = result.current.connect([['microphone', track]]);
    });
    expect(result.current.connectionStep).toBe('transport');
    expect(media.setDevice).not.toHaveBeenCalled();
    vi.mocked(getSession).mockClear();
    await act(async () => connection.resolve(undefined));
    expect(result.current.connectionStep).toBe('devices');
    expect(media.setDevice.mock.calls).toEqual([['microphone', true, track]]);
    expect(getSession).toHaveBeenCalledOnce();
    await act(async () => {
      devices.resolve(undefined);
      await joining;
    });
  });
});
