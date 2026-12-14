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
import {
  clearPrivateCache,
  getIdentityEpoch,
} from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';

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

/** @param {{cards?: {cardKey: string, content: unknown}[], saved?: unknown[], manuals?: unknown[], decks?: () => typeof deck[] | Promise<typeof deck[]>, cardError?: Error}} [options] */
function mockReads({
  cards = [],
  saved = [],
  manuals = [],
  decks,
  cardError,
} = {}) {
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
    if (path === '/me/decks')
      return response({ items: await (decks?.() ?? [deck]) });
    if (path === '/me/manual-cards') return response({ items: manuals });
    if (path === '/me/decks/deck-1/cards') {
      if (cardError) throw cardError;
      return response({ items: cards });
    }
    if (path === '/me/saved-items') return response({ items: saved });
    throw new Error('Unexpected GET ' + path);
  });
}

/** @param {string} [path] */
function open(path = '/decks') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  clearPrivateCache();
  vi.restoreAllMocks();
});

it('adds a saved source using its stable knowledge ID', async () => {
  const knowledge = {
    id: 'a'.repeat(24),
    versionId: 'b'.repeat(24),
    expression: '注文する',
    meaning: 'Gọi món',
    type: 'vocabulary',
    examples: [],
  };
  mockReads({ saved: [{ id: 'saved-1', knowledge, version: 1 }] });
  const add = vi
    .spyOn(api, 'put')
    .mockResolvedValue(response({ ...deck, version: 5 }));
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: /Ôn ở quán cà phê/ }),
  );
  await screen.findByRole('heading', { name: 'Bộ này còn trống' });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thẻ vào bộ' }));
  const picker = await screen.findByRole('dialog');
  const addButton = await within(picker).findByRole('button', {
    name: /^Thêm /,
  });
  await waitFor(() => expect(addButton).toBeEnabled());
  fireEvent.click(addButton);
  await waitFor(() =>
    expect(add).toHaveBeenCalledWith(
      `/me/decks/deck-1/cards/${encodeURIComponent(`knowledge:${knowledge.id}`)}`,
      { expectedVersion: 4 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
});

it('creates a manual card from the deck picker and adds it to that deck', async () => {
  mockReads();
  const created = {
    id: 'manual-1',
    cardKey: 'manual:manual-1',
    front: 'Mặt hỏi mới',
    back: 'Mặt đáp mới',
    version: 1,
  };
  const create = vi.spyOn(api, 'post').mockResolvedValue(response(created));
  let addAttempts = 0;
  const add = vi.spyOn(api, 'put').mockImplementation(async () => {
    addAttempts += 1;
    if (addAttempts === 1)
      throw new ApiError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Thử lại.',
      });
    return response({ ...deck, version: 5 });
  });
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: /Ôn ở quán cà phê/ }),
  );
  await screen.findByRole('heading', { name: 'Bộ này còn trống' });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thẻ vào bộ' }));
  fireEvent.click(screen.getByRole('button', { name: 'Thẻ thủ công' }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Tạo thẻ mới và thêm vào bộ' }),
  );
  fireEvent.change(screen.getByLabelText('Mặt hỏi'), {
    target: { value: created.front },
  });
  fireEvent.change(screen.getByLabelText('Mặt đáp'), {
    target: { value: created.back },
  });
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Tạo và thêm vào bộ',
    }),
  );
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith(
      '/me/manual-cards',
      { front: created.front, back: created.back },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
  expect(await screen.findByText(/Thẻ đã được lưu/)).toBeVisible();
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Thử thêm vào bộ',
    }),
  );
  await waitFor(() =>
    expect(add).toHaveBeenCalledWith(
      '/me/decks/deck-1/cards/manual%3Amanual-1',
      { expectedVersion: 4 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
  expect(create).toHaveBeenCalledTimes(1);
  expect(add).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('uses SC-14 and the server review ticket for a manual card in a personal deck', async () => {
  const deckId = 'a'.repeat(24);
  mockReads();
  const post = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/study/cards/query')
      return response({
        items: [
          {
            cardKey: `manual:${'b'.repeat(24)}`,
            front: 'Mặt hỏi',
            progress: { state: 'new' },
          },
        ],
      });
    if (path === '/study/cards/reveal')
      return response({
        back: 'Mặt đáp thủ công',
        reviewTicket: 'ticket-personal',
        preview: [{ rating: 3, dueAt: '2026-12-12T00:00:00Z' }],
      });
    if (path === '/study/reviews')
      return response({
        progress: { state: 'learning', dueAt: '2026-12-12T00:00:00Z' },
      });
    throw new Error(`Unexpected POST ${path}: ${JSON.stringify(body)}`);
  });
  open(`/study?scope=personalDeck&deckId=${deckId}&mode=all`);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Học bộ riêng' }),
  ).toBeVisible();
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/study/cards/query',
      expect.objectContaining({
        scope: { type: 'personalDeck', deckId },
        mode: 'all',
      }),
      expect.any(Object),
    ),
  );
  expect(screen.queryByRole('button', { name: /^Good/ })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Mở đáp án' }));
  expect(await screen.findByText('Mặt đáp thủ công')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Good/ }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/study/reviews',
      { reviewTicket: 'ticket-personal', rating: 3 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
});

it('shows the deck deletion scope and locks deck actions after 202', async () => {
  /** @type {(rows: typeof deck[]) => void} */
  let finishReload = () => {};
  /** @type {Promise<typeof deck[]>} */
  const reloaded = new Promise((resolve) => {
    finishReload = resolve;
  });
  let deleting = false;
  mockReads({ decks: () => (deleting ? reloaded : [deck]) });
  const remove = vi.spyOn(api, 'delete').mockImplementation(async () => {
    deleting = true;
    return response({ id: deck.id, status: 'deleting' });
  });
  open();
  expect(
    within(
      await screen.findByRole('navigation', { name: 'Điều hướng chính' }),
    ).getByRole('link', { name: 'Ôn cá nhân' }),
  ).toHaveAttribute('aria-current', 'page');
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
  finishReload([]);
  expect(await screen.findByText(/Bạn chưa có bộ riêng/)).toBeVisible();
});

it('shows the manual deletion scope and locks its actions after 202', async () => {
  const manual = {
    id: 'manual-1',
    cardKey: 'manual:manual-1',
    front: 'Mặt hỏi',
    back: 'Mặt đáp',
    version: 2,
  };
  mockReads({ manuals: [manual] });
  const remove = vi
    .spyOn(api, 'delete')
    .mockResolvedValue(response({ id: manual.id, status: 'deleting' }));
  open();
  fireEvent.click(await screen.findByRole('tab', { name: 'Thẻ thủ công' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Xóa' }));
  expect(
    screen.getByText(/Xóa thẻ này cùng log và tiến độ ôn của chính nó/),
  ).toBeVisible();
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa thẻ' }),
  );
  await waitFor(() => expect(screen.getByText('Đang xóa…')).toBeVisible());
  expect(remove).toHaveBeenCalledWith(
    '/me/manual-cards/manual-1?expectedVersion=2',
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
  expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
});

it('stops deck actions while the API reports a deleting resource', async () => {
  mockReads({
    cardError: new ApiError({
      status: 410,
      code: 'RESOURCE_DELETING',
      message: 'Đang xóa.',
    }),
  });
  open();
  fireEvent.click(
    await screen.findByRole('button', { name: /Ôn ở quán cà phê/ }),
  );
  expect(
    await screen.findByText(/Bộ hoặc thẻ trong bộ đang được xóa/),
  ).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Học bộ này' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thêm thẻ vào bộ' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Đổi tên' })).toBeDisabled();
});

it('disables an already related card in the add picker', async () => {
  const card = {
    cardKey: 'knowledge:word',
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
  fireEvent.click(screen.getByRole('button', { name: 'Thêm thẻ vào bộ' }));
  expect(
    await within(screen.getByRole('dialog')).findByRole('button', {
      name: /^Đã trong bộ:/,
    }),
  ).toBeDisabled();
  expect(add).not.toHaveBeenCalled();
});
