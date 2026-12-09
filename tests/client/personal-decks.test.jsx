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
import { MemoryRouter } from 'react-router';
import { App } from '../../client/src/App.jsx';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';

const deck = {
  id: 'deck-1',
  name: 'Ôn ở quán cà phê',
  version: 4,
  createdAt: '2026-12-01T00:00:00.000Z',
};

/** @param {unknown} data */
function response(data) {
  return {
    data,
    meta: { requestId: 'personal-test' },
    epoch: getIdentityEpoch(),
  };
}

/** @param {{cards?: {cardKey: string, content: unknown}[], saved?: unknown[]}} [options] */
function mockReads({ cards = [], saved = [] } = {}) {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me')
      return response({
        kind: 'user',
        user: {
          id: 'owner',
          displayName: 'Người học',
          role: 'learner',
          status: 'active',
        },
      });
    if (path === '/me/decks') return response({ items: [deck] });
    if (path === '/me/manual-cards') return response({ items: [] });
    if (path === '/me/decks/deck-1/cards') return response({ items: cards });
    if (path === '/me/saved-items') return response({ items: saved });
    throw new Error('Unexpected GET ' + path);
  });
}

function open() {
  render(
    <MemoryRouter initialEntries={['/decks']}>
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows the deck deletion scope and locks deck actions after 202', async () => {
  mockReads();
  const remove = vi
    .spyOn(api, 'delete')
    .mockImplementation(async () =>
      response({ id: deck.id, status: 'deleting' }),
    );
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: /Ôn ở quán cà phê/ }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ' }));
  expect(screen.getByText(/Thẻ gốc và tiến độ ôn vẫn được giữ/)).toBeVisible();
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa bộ' }),
  );
  await waitFor(() => expect(screen.getByText(/Đang xóa bộ…/)).toBeVisible());
  expect(remove).toHaveBeenCalledWith(
    '/me/decks/deck-1?expectedVersion=4',
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
  expect(screen.queryByRole('link', { name: 'Học bộ này' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Đổi tên' })).toBeDisabled();
});

it('disables an already related card in the add picker', async () => {
  const card = {
    cardKey: 'knowledge:word-version',
    content: {
      id: 'word',
      versionId: 'word-version',
      expression: '注文する',
      meaning: 'Gọi món',
      type: 'vocabulary',
      examples: [],
    },
  };
  mockReads({
    cards: [card],
    saved: [{ id: 'saved-1', version: 1, knowledge: card.content }],
  });
  const add = vi.spyOn(api, 'put');
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: /Ôn ở quán cà phê/ }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thẻ' }));
  expect(
    await screen.findByRole('button', { name: 'Đã trong bộ' }),
  ).toBeDisabled();
  expect(add).not.toHaveBeenCalled();
});
