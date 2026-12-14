import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { App } from '../../client/src/App.jsx';
import { SessionSummary } from '../../client/src/features/session-summary/SessionSummary.jsx';
import { api } from '../../client/src/services/api-client.js';
import {
  clearPrivateCache,
  getIdentityEpoch,
} from '../../client/src/services/cache.js';

const deckVersionId = '507f1f77bcf86cd799439011';
const sessionId = '507f1f77bcf86cd799439014';

/** @param {unknown} data */
function response(data) {
  return {
    data,
    meta: { requestId: 'summary-test' },
    epoch: getIdentityEpoch(),
  };
}

/** @param {string} [versionId] @param {Partial<import('react').ComponentProps<typeof SessionSummary>>} [props] */
function openSummary(versionId, props = {}) {
  render(
    <MemoryRouter initialEntries={['/summary']}>
      <Routes>
        <Route
          path="/summary"
          element={
            <SessionSummary
              sessionId={sessionId}
              summary={{
                session: {
                  members: [],
                  activeDurationMs: 0,
                  deckVersionId: versionId,
                },
                drawnCards: [],
                personal: { sessionId: 'session', noteVersion: 0, version: 0 },
                savedSources: [],
              }}
              note=""
              noteStatus="saved"
              onHome={() => {}}
              {...props}
            />
          }
        />
        <Route path="/*" element={<App />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  clearPrivateCache();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it('keeps note drafts when loading saved knowledge fails and retries', async () => {
  let fail = () => {};
  let attempts = 0;
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me')
      return response({
        kind: 'user',
        user: {
          id: 'owner',
          displayName: 'An',
          role: 'learner',
          status: 'active',
        },
      });
    if (path === `/sessions/${sessionId}/summary`)
      return response({
        session: { members: [], activeDurationMs: 0, deckVersionId },
        drawnCards: [],
        personal: { sessionId, noteVersion: 0, version: 0 },
        savedSources: [{ deckVersionId, knowledgeVersionId: 'v1' }],
      });
    if (path === `/topic-versions/${deckVersionId}/knowledge`) {
      if (++attempts === 1) {
        return /** @type {Promise<never>} */ (
          new Promise((_, reject) => {
            fail = () =>
              reject(Object.assign(new Error('Missing'), { status: 404 }));
          })
        );
      }
      return response({
        items: [{ versionId: 'v1', expression: '駅', meaning: 'Nhà ga' }],
      });
    }
    throw new Error('Unexpected GET ' + path);
  });
  const openSummary = () =>
    render(
      <MemoryRouter initialEntries={[`/sessions/${sessionId}/summary`]}>
        <App />
      </MemoryRouter>,
    );
  const first = openSummary();
  const note = await screen.findByLabelText('Ghi chú riêng');
  expect(screen.getByText('Đang tải kiến thức đã lưu…')).toBeVisible();
  fireEvent.change(note, { target: { value: 'draft' } });
  fail();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Thử lại kiến thức' }),
  );
  expect(await screen.findByText('駅')).toBeVisible();
  expect(screen.getByLabelText('Ghi chú riêng')).toHaveValue('draft');
  first.unmount();
  openSummary();
  expect(await screen.findByText('駅')).toBeVisible();
  expect(screen.getByLabelText('Ghi chú riêng')).toHaveValue('');
  expect(
    get.mock.calls.filter(([path]) => path.endsWith('/summary')),
  ).toHaveLength(1);
  expect(attempts).toBe(2);
});

it('opens the session topic flashcards and queries all cards for its deck version', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me')
      return response({
        kind: 'user',
        user: {
          id: 'owner',
          displayName: 'An',
          role: 'learner',
          status: 'active',
        },
      });
    if (path === `/topic-versions/${deckVersionId}`)
      return response({
        id: deckVersionId,
        contentId: 'topic',
        title: 'Gọi món',
        level: 'N5',
        description: '',
        knowledgeCount: 1,
        questionCount: 0,
      });
    if (
      path === `/topic-versions/${deckVersionId}/knowledge` ||
      path === '/me/saved-items'
    )
      return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  const post = vi.spyOn(api, 'post').mockImplementation(async (path) => {
    if (path === '/study/cards/query')
      return response({
        items: [
          {
            cardKey: 'knowledge:507f1f77bcf86cd799439012',
            front: '注文します',
            contentVersionId: '507f1f77bcf86cd799439013',
            progress: { state: 'new' },
          },
        ],
      });
    throw new Error('Unexpected POST ' + path);
  });
  openSummary(deckVersionId);
  fireEvent.click(screen.getByRole('link', { name: 'Ôn flashcard' }));
  expect(
    await screen.findByRole('button', { name: 'Mở đáp án' }),
  ).toBeVisible();
  expect(post).toHaveBeenCalledWith(
    '/study/cards/query',
    { scope: { type: 'topic', topicVersionId: deckVersionId }, mode: 'all' },
    expect.anything(),
  );
  expect(
    screen.queryByText(/Phạm vi học không hợp lệ/),
  ).not.toBeInTheDocument();
});

it('does not offer topic flashcards when the session has no selected deck', () => {
  openSummary();
  expect(
    screen.queryByRole('link', { name: 'Ôn flashcard' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Luyện quiz' }),
  ).not.toBeInTheDocument();
});

it('keeps learning links together and preserves the safety and home actions', () => {
  const onHome = vi.fn();
  const onOpenSafety = vi.fn();
  openSummary(deckVersionId, { onHome, onOpenSafety });
  const navigation = within(
    screen.getByRole('navigation', { name: 'Học tiếp sau phiên' }),
  );
  expect(navigation.getAllByRole('link')).toHaveLength(4);
  expect(
    navigation.getByRole('link', { name: 'Kiến thức đã lưu' }),
  ).toHaveAttribute('href', '/saved');
  fireEvent.click(
    navigation.getByRole('button', { name: 'Báo cáo / Chặn đối tác' }),
  );
  expect(onOpenSafety).toHaveBeenCalledOnce();
  fireEvent.click(navigation.getByRole('button', { name: 'Về trang chính' }));
  expect(onHome).toHaveBeenCalledOnce();
});

it('keeps the selected confidence and comment when choosing a new star', () => {
  const onAssessmentChange = vi.fn();
  openSummary(deckVersionId, {
    assessment: { confidence: 2, comment: 'Luyện phản xạ' },
    onAssessmentChange,
  });
  const rating = within(
    screen.getByRole('group', { name: 'Mức độ tự tin từ 1 đến 5' }),
  );
  expect(rating.getAllByRole('radio')).toHaveLength(5);
  expect(
    rating.getByRole('radio', { name: '2 sao, Còn khá khó' }),
  ).toBeChecked();
  fireEvent.click(rating.getByRole('radio', { name: '4 sao, Khá tự tin' }));
  expect(onAssessmentChange).toHaveBeenCalledWith({
    confidence: 4,
    comment: 'Luyện phản xạ',
  });
});

it('uses the topic quiz UI from summary, preserves the session on restart, and returns to summary', async () => {
  const activeQuiz = {
    id: 'session-quiz',
    deckVersionId,
    sourceSessionId: sessionId,
    status: 'inProgress',
    version: 0,
    total: 1,
    questions: [
      {
        questionVersionId: 'q1',
        type: 'multipleChoice',
        prompt: '何を飲みますか。',
        options: [
          { id: 'a', text: 'コーヒー' },
          { id: 'b', text: 'パン' },
        ],
      },
    ],
  };
  const submittedQuiz = {
    ...activeQuiz,
    status: 'submitted',
    version: 1,
    score: 1,
    answers: [{ questionVersionId: 'q1', optionId: 'a' }],
    results: [
      {
        questionVersionId: 'q1',
        isCorrect: true,
        correctOptionId: 'a',
        explanation: 'Cà phê là đồ uống.',
        knowledgeVersionIds: [],
      },
    ],
  };
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me')
      return response({
        kind: 'user',
        user: {
          id: 'owner',
          displayName: 'An',
          role: 'learner',
          status: 'active',
        },
      });
    if (path === `/topic-versions/${deckVersionId}`)
      return response({
        id: deckVersionId,
        contentId: 'topic',
        title: 'Quán cà phê',
        level: 'N5',
        description: '',
        knowledgeCount: 1,
        questionCount: 1,
      });
    if (path === '/quizzes/session-quiz') return response(activeQuiz);
    if (path === '/quizzes/session-quiz-retry')
      return response({ ...activeQuiz, id: 'session-quiz-retry' });
    if (path === `/sessions/${sessionId}/summary`)
      return response({
        session: { members: [], activeDurationMs: 0, deckVersionId },
        drawnCards: [],
        personal: { sessionId, noteVersion: 0, version: 0 },
        savedSources: [],
      });
    throw new Error('Unexpected GET ' + path);
  });
  let creates = 0;
  const post = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/quizzes') {
      expect(body).toEqual({ deckVersionId, sourceSessionId: sessionId });
      creates++;
      return response({
        ...activeQuiz,
        id: creates === 1 ? 'session-quiz' : 'session-quiz-retry',
      });
    }
    if (path === '/quizzes/session-quiz/submission')
      return response(submittedQuiz);
    throw new Error('Unexpected POST ' + path);
  });
  openSummary(deckVersionId);
  fireEvent.click(screen.getByRole('link', { name: 'Luyện quiz' }));
  expect(
    await screen.findByRole('heading', { name: 'Quiz (1 câu)' }),
  ).toBeVisible();
  expect(creates).toBe(1);
  expect(
    screen.getByRole('link', { name: 'Quiz', current: 'page' }),
  ).toBeVisible();
  const back = screen.getByRole('link', { name: 'Về tổng kết phiên' });
  expect(back).toHaveAttribute('href', `/sessions/${sessionId}/summary`);
  fireEvent.click(screen.getByRole('radio', { name: 'コーヒー' }));
  fireEvent.click(back);
  const dialog = await screen.findByRole('dialog', { name: 'Rời bài quiz?' });
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Ở lại làm tiếp' }),
  );
  expect(screen.getByRole('radio', { name: 'コーヒー' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
  expect(await screen.findByText('Cà phê là đồ uống.')).toBeVisible();
  expect(post).toHaveBeenCalledWith(
    '/quizzes/session-quiz/submission',
    {
      expectedVersion: 0,
      answers: [{ questionVersionId: 'q1', optionId: 'a' }],
    },
    expect.anything(),
  );
  expect(screen.getByRole('link', { name: 'Về tổng kết phiên' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Làm lại Quiz' }));
  expect(
    await screen.findByRole('radio', { name: 'コーヒー' }),
  ).not.toBeChecked();
  expect(creates).toBe(2);
  expect(get).toHaveBeenCalledWith(
    '/quizzes/session-quiz-retry',
    expect.anything(),
  );
  fireEvent.click(screen.getByRole('radio', { name: 'コーヒー' }));
  fireEvent.click(screen.getByRole('link', { name: 'Về tổng kết phiên' }));
  fireEvent.click(
    within(
      await screen.findByRole('dialog', { name: 'Rời bài quiz?' }),
    ).getByRole('button', { name: 'Về tổng kết phiên' }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Buổi luyện đã kết thúc' }),
  ).toBeVisible();
  expect(get).toHaveBeenCalledWith(
    `/sessions/${sessionId}/summary`,
    expect.anything(),
  );
});

it('names the member who left on the summary screen', () => {
  openSummary(undefined, {
    summary: {
      session: {
        members: [{ actorKey: 'user:b', displayName: 'Bình' }],
        activeDurationMs: 0,
        endReason: 'left',
        leftByActorKey: 'user:b',
      },
      drawnCards: [],
      personal: { sessionId, noteVersion: 0, version: 0 },
      savedSources: [],
    },
  });
  expect(
    screen.getByRole('heading', { name: 'Bình đã rời phòng' }),
  ).toBeDefined();
});
