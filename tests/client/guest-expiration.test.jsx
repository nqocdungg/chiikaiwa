import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { App } from '../../client/src/App.jsx';
import { api } from '../../client/src/services/api-client.js';
import {
  clearPrivateCache,
  getIdentityEpoch,
  getPrivateCache,
  setPrivateCache,
} from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';

const SESSION_ID = '507f1f77bcf86cd799439011';
const DECK_VERSION_ID = '507f1f77bcf86cd799439022';

/**
 * @template T
 * @param {T} data
 * @param {string} [serverTime]
 */
function envelope(data, serverTime = '2026-11-30T10:00:00.000Z') {
  return {
    data,
    meta: { requestId: 'req-test', serverTime },
    epoch: getIdentityEpoch(),
  };
}

/**
 * @param {string} [expiresAt]
 */
function makeGuestMe(expiresAt = '2026-11-30T10:15:00.000Z') {
  return {
    kind: 'guest',
    guest: {
      sessionId: SESSION_ID,
      status: 'summary',
      expiresAt,
    },
  };
}

const mockLearnerMe = {
  kind: 'user',
  user: {
    id: 'user-learner-1',
    email: 'learner@chiikaiwa.com',
    displayName: 'Minh Anh',
    avatarKey: 'default',
    role: 'learner',
    status: 'active',
    version: 1,
  },
};

const mockSummary = {
  session: {
    id: SESSION_ID,
    status: 'ended',
    endReason: 'left',
    activeDurationMs: 120000,
    deckVersionId: DECK_VERSION_ID,
    members: [
      { actorKey: 'user:host', displayName: 'Chủ phòng' },
      { actorKey: 'guest:g1', displayName: 'Khách' },
    ],
  },
  drawnCards: [
    {
      id: 'card-1',
      title: 'Gọi món ở quán cà phê',
      status: 'completed',
    },
  ],
  personal: {
    sessionId: SESSION_ID,
    note: 'Ghi chú ban đầu',
    noteVersion: 1,
    version: 1,
  },
  savedSources: [],
  quizAttempts: [],
};

const mockSavedPage = {
  items: [
    {
      id: 'saved-1',
      version: 2,
      savedAt: '2026-11-30T09:50:00.000Z',
      knowledge: {
        id: 'k-1',
        versionId: 'kv-1',
        type: 'vocabulary',
        expression: '注文',
        reading: 'ちゅうもん',
        meaning: 'Gọi món',
        examples: [],
      },
    },
  ],
  nextCursor: null,
};

const mockQuiz = {
  id: 'quiz-guest-1',
  deckVersionId: DECK_VERSION_ID,
  sourceSessionId: SESSION_ID,
  status: 'inProgress',
  total: 1,
  version: 1,
  questions: [
    {
      questionVersionId: 'qv-1',
      type: 'multipleChoice',
      prompt: '「注文」 nghĩa là gì?',
      options: [
        { id: 'opt-1', text: 'Gọi món' },
        { id: 'opt-2', text: 'Tính tiền' },
      ],
    },
  ],
};

describe('FE-025 Guest expiration UI and data isolation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.sessionStorage.clear();
    clearPrivateCache();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.sessionStorage.clear();
  });

  it.each(['/login', '/register'])(
    'honors a successful submission across the guest deadline on %s',
    async (path) => {
      vi.useFakeTimers();
      vi.setSystemTime(Date.parse('2026-11-30T10:14:58.000Z'));
      vi.spyOn(api, 'get')
        .mockResolvedValueOnce(
          envelope(makeGuestMe(), '2026-11-30T10:14:58.000Z'),
        )
        .mockRejectedValue(
          new ApiError({
            status: 410,
            code: 'GUEST_EXPIRED',
            message: 'expired',
          }),
        );
      /** @type {() => void} */
      let finish = () => {};
      const reply = new Promise((resolve) => {
        finish = () => resolve(envelope({ user: mockLearnerMe.user }));
      });
      const submit = vi.spyOn(api, 'post').mockReturnValue(reply);
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });
      fireEvent.change(screen.getByLabelText('Email', { exact: true }), {
        target: { value: 'test@example.test' },
      });
      fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), {
        target: { value: 'ValidPassword123!' },
      });
      if (path === '/register') {
        fireEvent.change(screen.getByLabelText('Tên hiển thị'), {
          target: { value: 'Học viên mới' },
        });
        fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
          target: { value: 'ValidPassword123!' },
        });
      }
      fireEvent.click(
        screen.getByRole('button', {
          name: path === '/login' ? 'Đăng nhập' : 'Tạo tài khoản',
        }),
      );
      expect(submit).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      await act(async () => {
        finish();
      });
      expect(
        path === '/login'
          ? screen.getByRole('heading', { name: 'Trang chính' })
          : screen.getByTestId('register-success-state'),
      ).toBeVisible();
    },
  );

  it('keeps summary data hidden until the first deadline sync succeeds on reconnect', async () => {
    let checks = 0;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        checks++;
        if (checks === 1)
          return envelope({
            kind: 'guest',
            guest: { sessionId: SESSION_ID, status: 'active' },
          });
        if (checks === 2)
          throw new ApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            message: 'offline',
          });
        return envelope(makeGuestMe());
      }
      if (path.endsWith('/summary')) return envelope(mockSummary);
      throw new Error('Unexpected GET ' + path);
    });
    render(
      <MemoryRouter initialEntries={['/sessions/' + SESSION_ID + '/summary']}>
        <App />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('button', { name: 'Thử lại' }),
    ).toBeVisible();
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    await act(async () => {
      globalThis.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByDisplayValue('Ghi chú ban đầu')).toBeVisible();
    expect(checks).toBe(3);
  });

  it('displays server-authoritative temporary access deadline on summary, saved, study, and quiz without extending on reload', async () => {
    vi.useFakeTimers();
    const initialNow = Date.parse('2026-11-30T10:00:00.000Z');
    const serverDeadline = '2026-11-30T10:15:00.000Z';
    vi.setSystemTime(initialNow);

    let currentServerNow = '2026-11-30T10:00:00.000Z';
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        return envelope(makeGuestMe(serverDeadline), currentServerNow);
      }
      if (path === `/sessions/${SESSION_ID}`) {
        return envelope(
          {
            id: SESSION_ID,
            status: 'ended',
            version: 2,
            members: mockSummary.session.members,
          },
          currentServerNow,
        );
      }
      if (path === `/sessions/${SESSION_ID}/summary`) {
        return envelope(mockSummary, currentServerNow);
      }
      if (path.startsWith('/me/saved-items')) {
        return envelope(mockSavedPage, currentServerNow);
      }
      if (path === '/quizzes/quiz-guest-1') {
        return envelope(mockQuiz, currentServerNow);
      }
      if (path === `/topic-versions/${DECK_VERSION_ID}`) {
        return envelope(
          {
            id: DECK_VERSION_ID,
            contentId: 'deck-1',
            title: 'Ở quán cà phê',
            level: 'N5',
            description: 'Hội thoại gọi món',
            knowledgeCount: 1,
            questionCount: 1,
          },
          currentServerNow,
        );
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    // 1. Summary view shows guest banner & 15:00 countdown
    const firstSummary = render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const banner = screen.getByTestId('guest-trial-banner');
    expect(banner).toHaveTextContent('Quyền học tạm');
    expect(within(banner).getByRole('timer')).toHaveTextContent('Còn 15:00');
    firstSummary.unmount();

    // 2. Simulate 4 minutes passing and a full page reload -> deadline does NOT reset to 15:00
    vi.setSystemTime(initialNow + 4 * 60 * 1000);
    currentServerNow = '2026-11-30T10:04:00.000Z';

    const reloadedSummary = render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(
      within(screen.getByTestId('guest-trial-banner')).getByRole('timer'),
    ).toHaveTextContent('Còn 11:00');
    reloadedSummary.unmount();

    // 3. Saved view (/saved) and Study placeholder (/study) also show remaining time
    const savedRender = render(
      <MemoryRouter initialEntries={['/saved']}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(
      within(screen.getByTestId('guest-trial-banner')).getByRole('timer'),
    ).toHaveTextContent('Còn 11:00');
    savedRender.unmount();

    const studyRender = render(
      <MemoryRouter initialEntries={['/study']}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(
      within(screen.getByTestId('guest-trial-banner')).getByRole('timer'),
    ).toHaveTextContent('Còn 11:00');
    studyRender.unmount();

    // 4. Quiz view (/quiz/:id) shows compact guest pill without expanding layout
    render(
      <MemoryRouter initialEntries={['/quiz/quiz-guest-1']}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const pill = screen.getByTestId('guest-trial-pill');
    expect(pill).toHaveTextContent('Quyền tạm');
    expect(within(pill).getByRole('timer')).toHaveTextContent('· Còn 11:00');
  });

  it('checks server once when countdown reaches 00:00 and transitions to SC-20 on 410 GUEST_EXPIRED without infinite retry', async () => {
    vi.useFakeTimers();
    const nowMs = Date.parse('2026-11-30T10:14:58.000Z');
    vi.setSystemTime(nowMs);

    let meCalls = 0;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        meCalls += 1;
        if (meCalls === 1) {
          return envelope(
            makeGuestMe('2026-11-30T10:15:00.000Z'),
            '2026-11-30T10:14:58.000Z',
          );
        }
        throw new ApiError({
          status: 410,
          code: 'GUEST_EXPIRED',
          message: 'Quyền truy cập tạm của khách đã hết hạn.',
        });
      }
      if (path === `/sessions/${SESSION_ID}`) {
        return envelope(
          {
            id: SESSION_ID,
            status: 'ended',
            version: 2,
            members: mockSummary.session.members,
          },
          '2026-11-30T10:14:58.000Z',
        );
      }
      if (path === `/sessions/${SESSION_ID}/summary`) {
        return envelope(mockSummary, '2026-11-30T10:14:58.000Z');
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('guest-trial-banner')).toBeVisible();
    expect(meCalls).toBe(1);

    // Advance past deadline (2 seconds -> 00:00) and then 10 more seconds
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12000);
    });

    expect(meCalls).toBe(2);
    expect(
      screen.getByRole('heading', { name: 'Phiên dùng thử đã kết thúc' }),
    ).toBeVisible();
  });

  it('hides private notes at the deadline through network failure and retries on reconnect', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-30T10:14:58.000Z'));
    let meCalls = 0;
    /** @type {((error: ApiError) => void) | undefined} */
    let finish;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        meCalls++;
        if (meCalls === 1)
          return envelope(makeGuestMe(), '2026-11-30T10:14:58.000Z');
        if (meCalls === 2)
          throw new ApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            message: 'offline',
          });
        return new Promise((resolve, reject) => {
          finish = reject;
        });
      }
      if (path === `/sessions/${SESSION_ID}`)
        return envelope(mockSummary.session);
      if (path === `/sessions/${SESSION_ID}/summary`)
        return envelope(mockSummary);
      throw new Error(`Unexpected GET ${path}`);
    });
    render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByDisplayValue('Ghi chú ban đầu')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeVisible();
    await act(async () => {
      globalThis.dispatchEvent(new Event('online'));
    });
    expect(meCalls).toBe(3);
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    await act(async () => {
      finish?.(
        new ApiError({
          status: 410,
          code: 'GUEST_EXPIRED',
          message: 'expired',
        }),
      );
    });
    expect(
      screen.getByRole('heading', { name: 'Phiên dùng thử đã kết thúc' }),
    ).toBeVisible();
  });

  it('retries from the button and restores protected data only after fresh active confirmation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-30T10:14:58.000Z'));
    let calls = 0;
    /** @type {((value: ReturnType<typeof envelope>) => void) | undefined} */
    let confirm;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        calls++;
        if (calls === 1)
          return envelope(makeGuestMe(), '2026-11-30T10:14:58.000Z');
        if (calls === 2)
          throw new ApiError({
            status: 0,
            code: 'NETWORK_ERROR',
            message: 'offline',
          });
        return new Promise((resolve) => {
          confirm = resolve;
        });
      }
      if (path === `/sessions/${SESSION_ID}`)
        return envelope(mockSummary.session);
      if (path === `/sessions/${SESSION_ID}/summary`)
        return envelope(mockSummary);
      throw new Error(`Unexpected GET ${path}`);
    });
    render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(calls).toBe(3);
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    await act(async () => {
      confirm?.(
        envelope(
          makeGuestMe('2026-11-30T10:16:00.000Z'),
          '2026-11-30T10:15:00.000Z',
        ),
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByDisplayValue('Ghi chú ban đầu')).toBeVisible();
    expect(
      screen.queryByText(
        'Đang xác minh quyền truy cập tạm. Nội dung đã được ẩn.',
      ),
    ).not.toBeInTheDocument();
  });

  it.each(['/register', '/login'])(
    'keeps the public form mounted at the guest deadline on %s',
    async (path) => {
      vi.useFakeTimers();
      vi.setSystemTime(Date.parse('2026-11-30T10:14:58.000Z'));
      let calls = 0;
      vi.spyOn(api, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/auth/me' && ++calls === 1)
          return envelope(makeGuestMe(), '2026-11-30T10:14:58.000Z');
        throw new ApiError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'offline',
        });
      });
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });
      fireEvent.change(screen.getByLabelText('Email', { exact: true }), {
        target: { value: 'guest@example.test' },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(screen.getByLabelText('Email', { exact: true })).toHaveValue(
        'guest@example.test',
      );
      expect(
        screen.getByRole('button', {
          name: path === '/register' ? 'Tạo tài khoản' : 'Đăng nhập',
        }),
      ).toBeVisible();
      expect(calls).toBe(2);
      if (path === '/login') {
        vi.spyOn(api, 'post').mockResolvedValue(
          envelope({ user: mockLearnerMe.user }),
        );
        fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), {
          target: { value: 'ValidPassword123!' },
        });
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
        });
        expect(
          screen.getByRole('heading', { name: 'Trang chính' }),
        ).toBeVisible();
        expect(
          screen.queryByText(
            'Đang xác minh quyền truy cập tạm. Nội dung đã được ẩn.',
          ),
        ).not.toBeInTheDocument();
      }
    },
  );

  it('keeps protected content hidden after an already-expired 200 without retrying in a loop', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-11-30T10:14:58.000Z'));
    let calls = 0;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        calls++;
        return envelope(
          makeGuestMe(),
          calls === 1 ? '2026-11-30T10:14:58.000Z' : '2026-11-30T10:15:00.000Z',
        );
      }
      if (path === `/sessions/${SESSION_ID}`)
        return envelope(mockSummary.session);
      if (path === `/sessions/${SESSION_ID}/summary`)
        return envelope(mockSummary);
      throw new Error(`Unexpected GET ${path}`);
    });
    render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByDisplayValue('Ghi chú ban đầu')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(
      screen.queryByDisplayValue('Ghi chú ban đầu'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Phiên dùng thử đã kết thúc' }),
    ).toBeVisible();
    expect(calls).toBe(2);
  });

  it.each(['invalid-id', '507f1f77bcf86cd799439099'])(
    'allows an active guest to return from an unavailable URL: %s',
    async (wrongId) => {
      vi.useFakeTimers();
      vi.setSystemTime(Date.parse('2026-11-30T10:00:00.000Z'));
      vi.spyOn(api, 'get').mockImplementation(async (path) => {
        if (path === '/auth/me') return envelope(makeGuestMe());
        if (path === `/sessions/${SESSION_ID}`)
          return envelope(mockSummary.session);
        if (path === `/sessions/${SESSION_ID}/summary`)
          return envelope(mockSummary);
        throw new Error(`Unexpected GET ${path}`);
      });
      render(
        <MemoryRouter initialEntries={[`/sessions/${wrongId}/summary`]}>
          <App />
        </MemoryRouter>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(
        screen.getByRole('heading', { name: 'Bạn không thể xem trang này' }),
      ).toBeVisible();
      expect(
        screen.queryByText('Phiên dùng thử đã kết thúc'),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('link', { name: 'Về trang chính' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(screen.getByTestId('guest-trial-banner')).toHaveTextContent(
        'Còn 15:00',
      );
    },
  );

  it.each([
    {
      label: '410 GUEST_EXPIRED',
      error: new ApiError({
        status: 410,
        code: 'GUEST_EXPIRED',
        message: 'Quyền truy cập tạm của khách đã hết hạn.',
      }),
    },
    {
      label: '401 SESSION_EXPIRED',
      error: new ApiError({
        status: 401,
        code: 'SESSION_EXPIRED',
        message: 'Phiên khách không còn hiệu lực.',
      }),
    },
  ])(
    'stops mid-note save, avoids false saved success, wipes cache, and navigates to SC-20 on $label',
    async ({ error }) => {
      setPrivateCache('guest-summary-cache', 'secret');
      vi.spyOn(api, 'get').mockImplementation(async (path) => {
        if (path === '/auth/me') return envelope(makeGuestMe());
        if (path === `/sessions/${SESSION_ID}`) {
          return envelope({
            id: SESSION_ID,
            status: 'ended',
            version: 2,
            members: mockSummary.session.members,
          });
        }
        if (path === `/sessions/${SESSION_ID}/summary`) {
          return envelope(mockSummary);
        }
        throw new Error(`Unexpected GET ${path}`);
      });
      const putSpy = vi.spyOn(api, 'put').mockRejectedValueOnce(error);

      render(
        <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
          <App />
        </MemoryRouter>,
      );

      const noteBox = await screen.findByLabelText('Ghi chú riêng');
      fireEvent.change(noteBox, {
        target: { value: 'Bản nháp mới của khách' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lưu ghi chú' }));

      expect(
        await screen.findByRole('heading', {
          name: 'Phiên dùng thử đã kết thúc',
        }),
      ).toBeVisible();
      expect(putSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Đã lưu riêng tư.')).toBeNull();
      expect(screen.queryByText('Ghi chú ban đầu')).toBeNull();
      expect(getPrivateCache('guest-summary-cache')).toBeUndefined();
    },
  );

  it.each([
    {
      label: '410 GUEST_EXPIRED',
      error: new ApiError({
        status: 410,
        code: 'GUEST_EXPIRED',
        message: 'Quyền truy cập tạm của khách đã hết hạn.',
      }),
    },
    {
      label: '401 AUTH_REQUIRED',
      error: new ApiError({
        status: 401,
        code: 'AUTH_REQUIRED',
        message: 'Vui lòng đăng nhập để tiếp tục.',
      }),
    },
  ])(
    'stops mid-quiz submit, clears quiz draft keys, and navigates to SC-20 on $label',
    async ({ error }) => {
      globalThis.sessionStorage.setItem(
        `ck-quiz-create:guest:${SESSION_ID}:${DECK_VERSION_ID}:`,
        'temp-create-key',
      );
      vi.spyOn(api, 'get').mockImplementation(async (path) => {
        if (path === '/auth/me') return envelope(makeGuestMe());
        if (path === '/quizzes/quiz-guest-1') return envelope(mockQuiz);
        if (path === `/topic-versions/${DECK_VERSION_ID}`) {
          return envelope({
            id: DECK_VERSION_ID,
            contentId: 'deck-1',
            title: 'Ở quán cà phê',
            level: 'N5',
            description: 'Hội thoại gọi món',
            knowledgeCount: 1,
            questionCount: 1,
          });
        }
        throw new Error(`Unexpected GET ${path}`);
      });
      const postSpy = vi.spyOn(api, 'post').mockRejectedValueOnce(error);

      render(
        <MemoryRouter initialEntries={['/quiz/quiz-guest-1']}>
          <App />
        </MemoryRouter>,
      );

      fireEvent.click(await screen.findByLabelText(/Gọi món/));
      fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));

      expect(
        await screen.findByRole('heading', {
          name: 'Phiên dùng thử đã kết thúc',
        }),
      ).toBeVisible();
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(
        globalThis.sessionStorage.getItem(
          `ck-quiz-create:guest:${SESSION_ID}:${DECK_VERSION_ID}:`,
        ),
      ).toBeNull();
    },
  );

  it('clears saved review data and transitions to SC-20 when guest expires mid-unsave on /saved', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return envelope(makeGuestMe());
      if (path.startsWith('/me/saved-items')) return envelope(mockSavedPage);
      throw new Error(`Unexpected GET ${path}`);
    });
    vi.spyOn(api, 'delete').mockRejectedValueOnce(
      new ApiError({
        status: 410,
        code: 'GUEST_EXPIRED',
        message: 'Quyền truy cập tạm của khách đã hết hạn.',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/saved']}>
        <App />
      </MemoryRouter>,
    );

    const unsaveBtn = await screen.findByRole('button', {
      name: 'Bỏ lưu 注文',
    });
    fireEvent.click(unsaveBtn);

    expect(
      await screen.findByRole('heading', {
        name: 'Phiên dùng thử đã kết thúc',
      }),
    ).toBeVisible();
    expect(screen.queryByText('注文')).toBeNull();
  });

  it('does NOT treat 410 RESOURCE_DELETING as guest expiration for an authenticated learner', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return envelope(mockLearnerMe);
      if (path.startsWith('/me/saved-items')) return envelope(mockSavedPage);
      throw new Error(`Unexpected GET ${path}`);
    });
    vi.spyOn(api, 'delete').mockRejectedValueOnce(
      new ApiError({
        status: 410,
        code: 'RESOURCE_DELETING',
        message: 'Tài nguyên đang được xóa.',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/saved']}>
        <App />
      </MemoryRouter>,
    );

    const unsaveBtn = await screen.findByRole('button', {
      name: 'Bỏ lưu 注文',
    });
    fireEvent.click(unsaveBtn);

    expect(
      await screen.findByText(
        'Trạng thái đã thay đổi. Danh sách đang được tải lại.',
      ),
    ).toBeVisible();
    await waitFor(() => {
      expect(
        vi
          .mocked(api.get)
          .mock.calls.filter(([path]) => path.startsWith('/me/saved-items'))
          .length,
      ).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByRole('button', { name: 'Bỏ lưu 注文' })).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Phiên dùng thử đã kết thúc' }),
    ).toBeNull();
  });

  it('prevents a late 200 response from restoring expired session summary or showing saved confirmation', async () => {
    /** @type {(val: any) => void} */
    let resolveLateSave = () => {};
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return envelope(makeGuestMe());
      if (path === `/sessions/${SESSION_ID}`) {
        return envelope({
          id: SESSION_ID,
          status: 'ended',
          version: 2,
          members: mockSummary.session.members,
        });
      }
      if (path === `/sessions/${SESSION_ID}/summary`) {
        return envelope(mockSummary);
      }
      throw new Error(`Unexpected GET ${path}`);
    });
    vi.spyOn(api, 'put').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLateSave = resolve;
        }),
    );

    const startEpoch = getIdentityEpoch();
    render(
      <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
        <App />
      </MemoryRouter>,
    );

    const noteBox = await screen.findByLabelText('Ghi chú riêng');
    fireEvent.change(noteBox, { target: { value: 'Đang lưu dở' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ghi chú' }));

    // Simulate an orthogonal guest expiration (e.g., from another request or tab wipe)
    act(() => {
      clearPrivateCache();
    });

    // Late 200 arrives with old epoch
    await act(async () => {
      resolveLateSave({
        data: {
          sessionId: SESSION_ID,
          note: 'Đang lưu dở',
          noteVersion: 2,
          version: 1,
        },
        meta: { requestId: 'late-200' },
        epoch: startEpoch,
      });
      await Promise.resolve();
    });

    // State was wiped on clearPrivateCache and MUST NOT show the old note or "Đã lưu riêng tư."
    expect(screen.queryByText('Đang lưu dở')).toBeNull();
    expect(screen.queryByText('Ghi chú ban đầu')).toBeNull();
  });

  it('guides expired guest to register without transferring trial data and keeps login/public routes functional', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') {
        throw new ApiError({
          status: 410,
          code: 'GUEST_EXPIRED',
          message: 'Quyền truy cập tạm của khách đã hết hạn.',
        });
      }
      if (path === '/me/coordination') {
        return envelope({ mode: 'idle', version: 1 });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    const postSpy = vi.spyOn(api, 'post').mockImplementation(async (path) => {
      if (path === '/auth/register') {
        return envelope({
          user: {
            id: 'new-user-1',
            email: 'newlearner@chiikaiwa.com',
            displayName: 'Học viên mới',
            avatarKey: 'default',
            role: 'learner',
            status: 'active',
            version: 1,
          },
        });
      }
      if (path === '/auth/login') {
        return envelope({
          user: {
            id: 'new-user-1',
            email: 'newlearner@chiikaiwa.com',
            displayName: 'Học viên mới',
            avatarKey: 'default',
            role: 'learner',
            status: 'active',
            version: 1,
          },
          expiresAt: '2026-12-07T00:00:00.000Z',
        });
      }
      throw new Error(`Unexpected POST ${path}`);
    });

    render(
      <MemoryRouter initialEntries={['/expired']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Phiên dùng thử đã kết thúc',
      }),
    ).toBeVisible();
    expect(screen.getByRole('note')).toHaveTextContent(
      /không được chuyển sang tài khoản mới/i,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Đăng ký tài khoản' }));

    expect(
      await screen.findByRole('heading', { name: 'Đăng ký' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        /Dữ liệu từ lượt dùng thử khách sẽ không được chuyển sang tài khoản này/i,
      ),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText('Tên hiển thị'), {
      target: { value: 'Học viên mới' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'newlearner@chiikaiwa.com' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'Password123' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'Password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));

    expect(await screen.findByTestId('register-success-state')).toBeVisible();
    expect(postSpy).toHaveBeenCalledWith('/auth/register', {
      email: 'newlearner@chiikaiwa.com',
      password: 'Password123',
      displayName: 'Học viên mới',
    });

    // Navigate to login and sign in cleanly without carrying guest state
    fireEvent.click(
      screen.getByRole('link', { name: 'Đi tới trang đăng nhập' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập' }),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText('Mật khẩu'), {
      target: { value: 'Password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(
      await screen.findByRole('heading', { name: 'Trang chính' }),
    ).toBeVisible();
    expect(screen.queryByTestId('guest-trial-banner')).toBeNull();
  });

  it.each(['note', 'assessment'])(
    'finishes a pending %s save before enabling the other personal action',
    async (first) => {
      vi.spyOn(api, 'get').mockImplementation(async (path) => {
        if (path === '/auth/me') return envelope(makeGuestMe());
        if (path === `/sessions/${SESSION_ID}`) {
          return envelope({ ...mockSummary.session, version: 2 });
        }
        if (path === `/sessions/${SESSION_ID}/summary`)
          return envelope(mockSummary);
        throw new Error(`Unexpected GET ${path}`);
      });
      /** @type {Array<{signal: AbortSignal | undefined, resolve: (value: any) => void}>} */
      const requests = [];
      const put = vi
        .spyOn(api, 'put')
        .mockImplementation(
          (_path, _body, options) =>
            new Promise((resolve) =>
              requests.push({ signal: options?.signal, resolve }),
            ),
        );
      render(
        <MemoryRouter initialEntries={[`/sessions/${SESSION_ID}/summary`]}>
          <App />
        </MemoryRouter>,
      );
      fireEvent.change(await screen.findByLabelText('Ghi chú riêng'), {
        target: { value: 'Ghi chú mới' },
      });
      fireEvent.click(screen.getByRole('radio', { name: /3 sao/ }));
      const noteButton = screen.getByRole('button', { name: 'Lưu ghi chú' });
      const assessmentButton = screen.getByRole('button', {
        name: 'Lưu tự đánh giá',
      });
      const [firstButton, secondButton] =
        first === 'note'
          ? [noteButton, assessmentButton]
          : [assessmentButton, noteButton];
      fireEvent.click(firstButton);
      expect(secondButton).toBeDisabled();
      fireEvent.click(secondButton);
      expect(put).toHaveBeenCalledTimes(1);
      expect(requests[0].signal?.aborted).toBe(false);
      const afterNote = {
        ...mockSummary.personal,
        note: 'Ghi chú mới',
        noteVersion: 2,
      };
      const afterAssessment = {
        ...mockSummary.personal,
        selfAssessment: { confidence: 3 },
        version: 2,
      };
      await act(async () =>
        requests[0].resolve(
          envelope(first === 'note' ? afterNote : afterAssessment),
        ),
      );
      expect(secondButton).toBeEnabled();
      fireEvent.click(secondButton);
      expect(put).toHaveBeenCalledTimes(2);
      await act(async () =>
        requests[1].resolve(
          envelope({
            ...afterNote,
            ...afterAssessment,
            note: 'Ghi chú mới',
            noteVersion: 2,
          }),
        ),
      );
      expect(screen.getByText('Đã lưu riêng tư.')).toBeVisible();
      expect(screen.getByText('Đã lưu tự đánh giá.')).toBeVisible();
    },
  );

  it('keeps public landing route accessible even if a prior guest session expired', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(
      new ApiError({
        status: 410,
        code: 'GUEST_EXPIRED',
        message: 'Hết quyền khách.',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Không gian luyện nói tiếng Nhật 1-1',
      }),
    ).toBeVisible();
  });
});
