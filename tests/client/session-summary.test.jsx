import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { App } from '../../client/src/App.jsx';
import { SessionSummary } from '../../client/src/features/session-summary/SessionSummary.jsx';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';

const deckVersionId = '507f1f77bcf86cd799439011';

/** @param {unknown} data */
function response(data) {
  return {
    data,
    meta: { requestId: 'summary-test' },
    epoch: getIdentityEpoch(),
  };
}

/** @param {string} [versionId] */
function openSummary(versionId) {
  render(
    <MemoryRouter initialEntries={['/summary']}>
      <Routes>
        <Route
          path="/summary"
          element={
            <SessionSummary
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
  vi.restoreAllMocks();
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
});
