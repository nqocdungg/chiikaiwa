import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AddKnowledgeToDeck } from '../../client/src/features/personal-decks/AddKnowledgeToDeck.jsx';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';

/** @type {import('../../client/src/features/library/library-api.js').Knowledge} */
const knowledge = {
  id: 'a'.repeat(24),
  versionId: 'd'.repeat(24),
  type: 'vocabulary',
  expression: '右',
  meaning: 'Bên phải',
  examples: [],
};
const existingDeck = { id: 'b'.repeat(24), name: 'N5', version: 2 };
const newDeck = { id: 'c'.repeat(24), name: 'Hằng ngày', version: 3 };

/** @param {unknown} data */
function response(data) {
  return { data, meta: {}, epoch: getIdentityEpoch() };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('shows existing deck membership before adding and turns the plus into a check after success', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/me/decks')
      return response({ items: [existingDeck, newDeck], nextCursor: null });
    if (path === `/me/decks/${existingDeck.id}/cards`)
      return response({ items: [], nextCursor: 'next' });
    if (path === `/me/decks/${existingDeck.id}/cards?cursor=next`)
      return response({
        items: [{ cardKey: `knowledge:${knowledge.id}` }],
        nextCursor: null,
      });
    if (path === `/me/decks/${newDeck.id}/cards`)
      return response({ items: [], nextCursor: null });
    throw new Error(`Unexpected GET ${path}`);
  });
  const add = vi
    .spyOn(api, 'put')
    .mockResolvedValue(response({ ...newDeck, version: 4 }));
  const close = vi.fn();

  render(
    <MemoryRouter>
      <AddKnowledgeToDeck knowledge={knowledge} onClose={close} />
    </MemoryRouter>,
  );

  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    screen.getByRole('region', { name: 'Thêm 右 vào bộ riêng' }),
  ).toBeVisible();
  expect(
    await screen.findByRole('button', { name: 'Đã có trong bộ N5' }),
  ).toBeDisabled();
  const addButton = await screen.findByRole('button', {
    name: 'Thêm vào bộ Hằng ngày',
  });
  await waitFor(() => expect(addButton).toBeEnabled());
  fireEvent.click(addButton);

  await waitFor(() =>
    expect(add).toHaveBeenCalledWith(
      `/me/decks/${newDeck.id}/cards/${encodeURIComponent(`knowledge:${knowledge.id}`)}`,
      { expectedVersion: 3 },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    ),
  );
  expect(
    await screen.findByRole('button', { name: 'Đã có trong bộ Hằng ngày' }),
  ).toBeDisabled();
  expect(add).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Đóng danh sách bộ' }),
    ).toBeEnabled(),
  );
  fireEvent.keyDown(
    screen.getByRole('region', { name: 'Thêm 右 vào bộ riêng' }),
    { key: 'Escape' },
  );
  expect(close).toHaveBeenCalledTimes(1);
});
