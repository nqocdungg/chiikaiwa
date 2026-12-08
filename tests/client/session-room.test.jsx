import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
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
    expect(result.current.error).toBe('timeout');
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
    fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ' }));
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
    leaving: false,
    accessDenied: false,
    screenShare: { action: null },
    claimScreen: vi.fn(),
    stopScreen: vi.fn(),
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

describe('Camera preview before entering the room', () => {
  function fakeCamera() {
    return /** @type {any} */ ({
      attach: vi.fn(),
      detach: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
      stop: vi.fn(),
    });
  }

  it('passes the microphone and camera choices to the join action', async () => {
    const { live } = renderRoom({ session: preparing, media: null });
    const mic = screen.getByRole('button', { name: 'Micrô' });
    const audio = fakeCamera();
    const camera = fakeCamera();
    vi.mocked(createLocalAudioTrack).mockResolvedValue(audio);
    vi.mocked(createLocalVideoTrack).mockResolvedValue(camera);
    expect(mic).toHaveAttribute('aria-pressed', 'false');
    await act(async () => fireEvent.click(mic));
    expect(createLocalAudioTrack).toHaveBeenCalledOnce();
    expect(mic).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(mic);
    expect(audio.stop).toHaveBeenCalledOnce();
    expect(mic).toHaveAttribute('aria-pressed', 'false');
    const replacement = fakeCamera();
    vi.mocked(createLocalAudioTrack).mockResolvedValue(replacement);
    await act(async () => fireEvent.click(mic));
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Camera' })),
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
      const camera = screen.getByRole('button', { name: 'Camera' });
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
      fireEvent.click(screen.getByRole('button', { name: 'Camera' })),
    );
    const video = screen.getByLabelText('Hình ảnh xem trước từ camera');
    expect(video).toBeVisible();
    expect(track.attach).toHaveBeenCalledWith(video);
    expect(live.connect).not.toHaveBeenCalled();
    expect(getMediaToken).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    expect(screen.getByRole('button', { name: 'Camera' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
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
      fireEvent.click(screen.getByRole('button', { name: 'Micrô' })),
    );
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...live, session: null, accessDenied: true }}
      />,
    );
    expect(track.stop).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Micrô' })).toBeNull();
  });

  it('stops a pending camera track when the user continues into the room', async () => {
    const pending = deferred();
    vi.mocked(createLocalVideoTrack).mockReturnValue(pending.promise);
    render(
      <MemoryRouter initialEntries={['/__dev/room?state=preparing']}>
        <RoomPreview />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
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
    { name: 'Camera', label: 'camera', createTrack: createLocalVideoTrack },
    { name: 'Micrô', label: 'micrô', createTrack: createLocalAudioTrack },
  ])(
    'reports denied $name permission before joining',
    async ({ name, label, createTrack }) => {
      const { live } = renderRoom({ session: preparing, media: null });
      vi.mocked(createTrack).mockRejectedValue(
        new DOMException('denied', 'NotAllowedError'),
      );
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name })),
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
  it('closes the ready dialog and waits for the partner inside the room', () => {
    const { media, props, live, rerender } = renderRoom({
      session: preparing,
      media: null,
    });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    rerender(
      <KaiwaRoom
        {...props}
        live={{ ...live, media: /** @type {any} */ (media) }}
      />,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Đang chờ bạn luyện' }),
    ).toBeVisible();
    expect(screen.queryByText(/giây chọn bộ/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Micro' }));
    expect(media.setDevice).toHaveBeenNthCalledWith(1, 'camera', true);
    expect(media.setDevice).toHaveBeenNthCalledWith(2, 'microphone', true);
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
  it('shows SDK reconnecting for both members even when remote participants are cached', () => {
    const media = fakeMedia();
    media.room.state = ConnectionState.Reconnecting;
    media.room.remoteParticipants.set('user:b', media.room.localParticipant);
    renderRoom({
      media: /** @type {any} */ (media),
      session: { ...preparing, status: 'reconnecting' },
    });
    expect(screen.getAllByText('Đang kết nối lại')).toHaveLength(2);
    expect(screen.queryByText('Đã kết nối')).toBeNull();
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
    expect(screen.getByText('Bạn luyện: Đang chờ kết nối')).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Thử lại kết nối' }),
    ).toBeDefined();
    expect(
      screen.getByRole('button', { name: 'Hủy và rời phiên' }),
    ).toBeDefined();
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
  it('reuses the room and three design cards without calling media or Session services', () => {
    render(
      <MemoryRouter initialEntries={['/__dev/room?state=chat']}>
        <RoomPreview />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Phòng Kaiwa' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'カフェで' })).toBeDefined();
    expect(screen.getByRole('heading', { name: '大学生活' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'アルバイト' })).toBeDefined();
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
