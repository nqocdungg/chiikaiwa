import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { App } from '../../client/src/App.jsx';
import { api } from '../../client/src/services/api-client.js';
import {
  clearPrivateCache,
  getIdentityEpoch,
} from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';

const learnerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const learner = {
  kind: 'user',
  user: {
    id: learnerId,
    displayName: 'Minh Anh',
    role: 'learner',
    status: 'active',
  },
};
const guest = {
  kind: 'guest',
  guest: { sessionId: 'bbbbbbbbbbbbbbbbbbbbbbbb', status: 'active' },
};
const session = {
  id: '111111111111111111111111',
  status: 'ended',
  members: [
    { actorKey: `user:${learnerId}`, displayName: 'Minh Anh' },
    { actorKey: 'guest:cccccccccccccccccccccccc', displayName: 'Khách' },
  ],
  startedAt: '2026-11-30T10:00:00.000Z',
  endedAt: '2026-11-30T10:15:00.000Z',
  endReason: 'connection_timeout',
  activeDurationMs: 872000,
};
const quiz = {
  id: '222222222222222222222222',
  deckVersionId: '333333333333333333333333',
  status: 'submitted',
  total: 5,
  score: 4,
  createdAt: '2026-11-30T11:00:00.000Z',
  submittedAt: '2026-11-30T11:05:00.000Z',
};

/** @param {unknown} data */
function response(data) {
  return { data, meta: {}, epoch: getIdentityEpoch() };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

function openHistory() {
  render(
    <MemoryRouter initialEntries={['/history']}>
      <LocationProbe />
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  clearPrivateCache();
  vi.restoreAllMocks();
});

it('shows ended sessions and submitted quizzes, including independent quiz results, with their existing detail routes', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      return response({
        items: [
          session,
          {
            ...session,
            id: 'waiting',
            status: 'waiting',
            startedAt: undefined,
          },
        ],
        totalCount: 1,
        nextCursor: null,
      });
    if (path === '/me/quizzes')
      return response({
        items: [quiz, { ...quiz, id: 'draft', status: 'inProgress' }],
        nextCursor: null,
      });
    throw new Error('Unexpected GET ' + path);
  });

  openHistory();
  expect(
    await screen.findByRole('heading', { name: 'Lịch sử luyện tập' }),
  ).toBeVisible();
  expect(
    await screen.findByText('1', { selector: '.ck-history-total strong' }),
  ).toBeVisible();
  const sessions = screen.getByRole('region', { name: 'Phiên luyện nói' });
  const quizzes = screen.getByRole('region', { name: 'Kết quả quiz' });
  expect(await within(sessions).findByText('Khách')).toBeVisible();
  expect(within(sessions).getByText('Hết thời gian kết nối lại')).toBeVisible();
  expect(within(sessions).getByText('14 phút 32 giây')).toBeVisible();
  expect(await within(quizzes).findByText('Quiz độc lập')).toBeVisible();
  expect(within(quizzes).getByText('4/5 câu đúng')).toBeVisible();
  expect(within(sessions).getAllByRole('link')).toHaveLength(1);
  expect(within(quizzes).getAllByRole('link')).toHaveLength(1);

  fireEvent.click(within(sessions).getByRole('link'));
  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/sessions/${session.id}/summary`,
    ),
  );
});

it('keeps a long partner name and the summary link available in the history row', async () => {
  const longName = 'M'.repeat(100);
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      return response({
        items: [
          {
            ...session,
            members: [
              session.members[0],
              { actorKey: 'user:partner', displayName: longName },
            ],
          },
        ],
        totalCount: 1,
        nextCursor: null,
      });
    if (path === '/me/quizzes')
      return response({ items: [], nextCursor: null });
    throw new Error('Unexpected GET ' + path);
  });

  openHistory();
  const sessions = await screen.findByRole('region', {
    name: 'Phiên luyện nói',
  });
  expect(
    await within(sessions).findByRole('heading', { name: longName }),
  ).toBeVisible();
  expect(
    within(sessions).getByRole('link', { name: new RegExp(longName) }),
  ).toBeVisible();
});

it('uses independent cursors, appends without duplicate rows, and retries a failed next page', async () => {
  let quizPageAttempts = 0;
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      return response({ items: [session], nextCursor: 's+2', totalCount: 2 });
    if (path === '/me/quizzes')
      return response({ items: [quiz], nextCursor: 'q+2' });
    if (path === '/me/sessions?cursor=s%2B2')
      return response({
        items: [
          session,
          {
            ...session,
            id: '444444444444444444444444',
            endReason: 'selection_timeout',
          },
        ],
        totalCount: 2,
        nextCursor: null,
      });
    if (path === '/me/quizzes?cursor=q%2B2') {
      quizPageAttempts += 1;
      if (quizPageAttempts === 1) throw new Error('Network error');
      return response({
        items: [quiz, { ...quiz, id: '555555555555555555555555', score: 3 }],
        nextCursor: null,
      });
    }
    throw new Error('Unexpected GET ' + path);
  });

  openHistory();
  const sessions = await screen.findByRole('region', {
    name: 'Phiên luyện nói',
  });
  const quizzes = screen.getByRole('region', { name: 'Kết quả quiz' });
  expect(
    await screen.findByText('2', { selector: '.ck-history-total strong' }),
  ).toBeVisible();
  fireEvent.click(
    await within(sessions).findByRole('button', { name: 'Xem thêm phiên' }),
  );
  await waitFor(() =>
    expect(within(sessions).getAllByRole('link')).toHaveLength(2),
  );
  expect(
    within(sessions).getByText('Chưa chọn bộ trong thời gian cho phép'),
  ).toBeVisible();
  fireEvent.click(
    await within(quizzes).findByRole('button', { name: 'Xem thêm kết quả' }),
  );
  expect(await within(quizzes).findByRole('alert')).toHaveTextContent(
    'Không tải được trang tiếp theo',
  );
  fireEvent.click(within(quizzes).getByRole('button', { name: 'Thử tải lại' }));
  await waitFor(() =>
    expect(within(quizzes).getAllByRole('link')).toHaveLength(2),
  );
  expect(get).toHaveBeenCalledWith(
    '/me/sessions?cursor=s%2B2',
    expect.any(Object),
  );
  expect(get).toHaveBeenCalledWith(
    '/me/quizzes?cursor=q%2B2',
    expect.any(Object),
  );
});

it('opens the stored quiz result by quiz ID', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      return response({ items: [], nextCursor: null });
    if (path === '/me/quizzes')
      return response({ items: [quiz], nextCursor: null });
    if (path === `/quizzes/${quiz.id}`)
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Không có quyền',
      });
    throw new Error('Unexpected GET ' + path);
  });
  openHistory();
  const quizzes = await screen.findByRole('region', { name: 'Kết quả quiz' });
  fireEvent.click(await within(quizzes).findByRole('link'));
  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/quiz/${quiz.id}`,
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Không tìm thấy bài quiz' }),
  ).toBeVisible();
});

it('shows loading, empty, and initial error separately, then retries the failed list', async () => {
  /** @type {(value: ReturnType<typeof response>) => void} */
  let releaseSessions = () => {};
  let quizAttempts = 0;
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      return /** @type {Promise<ReturnType<typeof response>>} */ (
        new Promise((resolve) => {
          releaseSessions = resolve;
        })
      );
    if (path === '/me/quizzes') {
      quizAttempts += 1;
      if (quizAttempts === 1) throw new Error('Network error');
      return response({ items: [], nextCursor: null });
    }
    throw new Error('Unexpected GET ' + path);
  });

  openHistory();
  const sessions = await screen.findByRole('region', {
    name: 'Phiên luyện nói',
  });
  const quizzes = screen.getByRole('region', { name: 'Kết quả quiz' });
  expect(within(sessions).getByRole('status')).toHaveTextContent('Đang tải');
  expect(await within(quizzes).findByRole('alert')).toHaveTextContent(
    'Không tải được lịch sử',
  );
  fireEvent.click(within(quizzes).getByRole('button', { name: 'Thử lại' }));
  expect(
    await within(quizzes).findByText('Bạn chưa có kết quả quiz nào đã nộp.'),
  ).toBeVisible();
  releaseSessions(response({ items: [], nextCursor: null }));
  expect(
    await within(sessions).findByText(
      'Bạn chưa có phiên luyện nói nào đã kết thúc.',
    ),
  ).toBeVisible();
});

it('does not load account history for a guest', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(guest);
    throw new Error('Unexpected GET ' + path);
  });
  openHistory();
  await waitFor(() =>
    expect(screen.getByTestId('location')).toHaveTextContent('/invitation'),
  );
  expect(get).not.toHaveBeenCalledWith('/me/sessions', expect.anything());
  expect(get).not.toHaveBeenCalledWith('/me/quizzes', expect.anything());
});

it('does not expose a link when the server rejects cross-owner history access', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(learner);
    if (path === '/me/sessions')
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Không có quyền',
      });
    if (path === '/me/quizzes')
      return response({ items: [], nextCursor: null });
    throw new Error('Unexpected GET ' + path);
  });
  openHistory();
  const sessions = await screen.findByRole('region', {
    name: 'Phiên luyện nói',
  });
  expect(await within(sessions).findByRole('alert')).toHaveTextContent(
    'Không tải được lịch sử',
  );
  expect(within(sessions).queryByRole('link')).not.toBeInTheDocument();
});
