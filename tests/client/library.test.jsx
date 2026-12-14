import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  configure,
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

configure({ asyncUtilTimeout: 5000 });

const user = {
  kind: 'user',
  user: {
    id: 'library-owner',
    displayName: 'Minh Anh',
    role: 'learner',
    status: 'active',
  },
};
const topic = {
  id: 'topic',
  versionId: 'deck-version',
  title: 'Gọi món ở quán cà phê',
  level: 'N5',
  description: 'Luyện gọi đồ uống.',
};
const detail = {
  ...topic,
  id: topic.versionId,
  contentId: topic.id,
  knowledgeCount: 1,
  questionCount: 1,
};
const word = {
  id: 'knowledge',
  versionId: 'word-old',
  type: 'grammar',
  expression: 'これをお願いします',
  reading: 'これをおねがいします',
  meaning: 'Cho tôi món này.',
  examples: [
    { japanese: 'コーヒーをお願いします。', vietnamese: 'Cho tôi cà phê.' },
  ],
};
const saved = {
  id: 'saved-item',
  version: 3,
  knowledge: { ...word, versionId: 'word-new' },
};

/** @param {unknown} data */
function response(data) {
  return {
    data,
    meta: { requestId: 'library-test' },
    epoch: getIdentityEpoch(),
  };
}

/** @param {string} path */
function open(path) {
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
  vi.unstubAllGlobals();
});

it('opens the compact menu and the selected island topic in separate dialogs', async () => {
  vi.stubGlobal('matchMedia', (query = '') => ({
    matches: query.startsWith('(width <'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topics') return response({ items: [topic] });
    throw new Error('Unexpected GET ' + path);
  });
  open('/topics');
  const spot = await screen.findByRole('button', {
    name: topic.title + ', N5',
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mở menu' }));
  const menu = screen.getByRole('dialog', { name: 'Chiikaiwa' });
  expect(
    within(menu).getByRole('link', { name: 'Kho chủ đề' }),
  ).toHaveAttribute('aria-current', 'page');
  fireEvent.keyDown(menu, { key: 'Escape' });
  fireEvent.click(spot);
  const sheet = screen.getByRole('dialog', { name: 'Bộ chủ đề' });
  expect(
    within(sheet).getByRole('heading', { name: topic.title }),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByRole('link', { name: 'Bắt đầu học' }),
  ).toHaveAttribute('href', '/topics/' + topic.versionId);
  fireEvent.click(
    within(sheet).getByRole('button', { name: 'Đóng giới thiệu chủ đề' }),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('greets from the clicked topic, including the initially selected topic', async () => {
  const second = { ...topic, id: 'second', title: 'Mua sắm' };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topics') return response({ items: [topic, second] });
    throw new Error('Unexpected GET ' + path);
  });
  open('/topics');
  const firstButton = await screen.findByRole('button', {
    name: topic.title + ', N5',
  });
  const secondButton = screen.getByRole('button', { name: 'Mua sắm, N5' });
  const greeting = () =>
    globalThis.document.querySelectorAll(
      '.ck-topic-greeting[data-open="true"]',
    );
  expect(greeting()).toHaveLength(0);
  fireEvent.click(firstButton);
  expect(greeting()).toHaveLength(1);
  expect(firstButton.parentElement?.contains(greeting()[0] ?? null)).toBe(true);
  expect(greeting()[0]?.querySelector('img')).toHaveAttribute(
    'data-asset-id',
    'mascot_chiikawa_peek',
  );
  fireEvent.click(secondButton);
  expect(greeting()).toHaveLength(1);
  expect(secondButton.parentElement?.contains(greeting()[0] ?? null)).toBe(
    true,
  );
  const previous = greeting()[0];
  fireEvent.click(secondButton);
  expect(greeting()).toHaveLength(1);
  expect(greeting()[0]).not.toBe(previous);
  expect(secondButton).toHaveAttribute('aria-pressed', 'true');
});

it('shows up to five topics per island and resets pagination when the level changes', async () => {
  const topics = Array.from({ length: 6 }, (_, index) => ({
    ...topic,
    id: 'topic-' + index,
    versionId: 'version-' + index,
    title: topic.title + ' ' + (index + 1),
  }));
  const filteredTopic = {
    ...topic,
    title: 'Tìm đường đến nhà ga',
    level: 'N4',
  };
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topics')
      return response({ items: topics.slice(0, 5), nextCursor: 'page-two' });
    if (path === '/topics?cursor=page-two')
      return response({ items: topics.slice(5) });
    if (path === '/topics?level=N4')
      return response({ items: [filteredTopic] });
    throw new Error('Unexpected GET ' + path);
  });
  open('/topics');
  expect(
    await screen.findByRole('heading', { name: topics[0]?.title }),
  ).toBeVisible();
  const map = screen.getByRole('list', { name: 'Bộ chủ đề trên đảo' });
  expect(within(map).getAllByRole('button')).toHaveLength(5);
  fireEvent.click(
    within(map).getByRole('button', {
      name: new RegExp(topics[2]?.title ?? ''),
    }),
  );
  expect(screen.getByRole('heading', { name: topics[2]?.title })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Bắt đầu học' })).toHaveAttribute(
    'href',
    '/topics/version-2',
  );
  const terrain = globalThis.document.querySelector('.ck-topic-map__terrain');
  expect(screen.queryByTestId('island-catch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Trang đảo tiếp theo' }));
  const catchOnNext = screen.getByTestId('island-catch');
  expect(within(map).getAllByRole('button')).toHaveLength(1);
  expect(screen.getByText('Đảo 2', { exact: true })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Bắt đầu học' })).toHaveAttribute(
    'href',
    '/topics/version-5',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Trang đảo 2' }));
  expect(screen.getByText('Đảo 2', { exact: true })).toBeVisible();
  expect(screen.getByTestId('island-catch')).toBe(catchOnNext);
  fireEvent.click(screen.getByRole('button', { name: 'Trang đảo 1' }));
  expect(screen.getByTestId('island-catch')).not.toBe(catchOnNext);
  expect(screen.getByText('Đảo 1', { exact: true })).toBeVisible();
  expect(globalThis.document.querySelector('.ck-topic-map__terrain')).toBe(
    terrain,
  );

  const filters = screen.getByRole('group', { name: 'Trình độ' });
  expect(within(filters).getAllByRole('button')).toHaveLength(6);
  const n4 = within(filters).getByRole('button', { name: 'N4' });
  fireEvent.click(n4);
  expect(n4).toHaveAttribute('aria-pressed', 'true');
  expect(
    await screen.findByRole('heading', { name: filteredTopic.title }),
  ).toBeVisible();
  expect(screen.getByText('Đảo 1', { exact: true })).toBeVisible();
  expect(screen.queryByTestId('island-catch')).toBeNull();
  expect(globalThis.document.querySelector('.ck-topic-map__terrain')).toBe(
    terrain,
  );
  expect(get.mock.calls.map(([path]) => path)).toContain('/topics?level=N4');
  expect(screen.getByRole('link', { name: 'Bắt đầu học' })).toHaveAttribute(
    'href',
    '/topics/deck-version',
  );
});

it('opens search inline and restores focus when it closes', async () => {
  const secondTopic = {
    ...topic,
    id: 'travel',
    title: 'Đi du lịch',
    landmarkAssetId: 'landmark_hotel_001',
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topics') return response({ items: [topic, secondTopic] });
    throw new Error('Unexpected GET ' + path);
  });
  open('/topics');
  expect(
    await screen.findByRole('heading', { name: topic.title }),
  ).toBeVisible();

  expect(
    screen.getByRole('button', { name: 'Đi du lịch, N5' }).querySelector('img'),
  ).toHaveAttribute('data-asset-id', 'landmark_hotel_001');
  expect(
    screen
      .getByRole('button', { name: topic.title + ', N5' })
      .querySelector('img'),
  ).toHaveAttribute('data-asset-id', 'landmark_cafe_001');

  const search = screen.getByRole('button', { name: 'Tìm bộ chủ đề' });
  expect(search).toHaveTextContent(/^$/u);
  fireEvent.click(search);
  const field = screen.getByRole('searchbox', { name: 'Từ khóa' });
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: 'du lịch' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(search).toHaveAttribute('aria-expanded', 'false');
  expect(search).toHaveFocus();

  fireEvent.click(search);
  const reopened = screen.getByRole('searchbox', { name: 'Từ khóa' });
  expect(reopened).toHaveValue('');
  fireEvent.change(reopened, { target: { value: 'du lịch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
  expect(
    await screen.findByRole('heading', { name: secondTopic.title }),
  ).toBeVisible();
  expect(search).toHaveAttribute('aria-expanded', 'false');
  expect(search).toHaveFocus();

  fireEvent.click(search);
  expect(screen.getByRole('searchbox', { name: 'Từ khóa' })).toHaveValue(
    'du lịch',
  );
  expect(screen.getByRole('button', { name: 'N4' })).toBeVisible();
  fireEvent.pointerDown(
    screen.getByRole('heading', { name: secondTopic.title }),
  );
  expect(search).toHaveAttribute('aria-expanded', 'false');
});

it('keeps one learner header mounted when navigating from home to library and history', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') {
      return response({
        ...user,
        user: { ...user.user, profile: { level: 'N5' } },
      });
    }
    if (path === '/me/coordination') return response({ mode: 'idle' });
    if (path === '/topics') return response({ items: [topic] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error(`Unexpected GET ${path}`);
  });
  open('/home');
  const nav = await screen.findByRole('navigation', {
    name: 'Điều hướng chính',
  });
  const main = screen.getByRole('main');
  const account = screen.getByRole('button', {
    name: 'Menu tài khoản: Minh Anh',
  });
  const level = screen.getByText('N5', { exact: true });
  expect(account).not.toContainElement(level);
  expect(
    level.compareDocumentPosition(account) &
      globalThis.Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  expect(within(nav).getByRole('link', { name: 'Trang chủ' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  fireEvent.click(within(nav).getByRole('link', { name: 'Kho chủ đề' }));
  expect(
    await screen.findByRole('heading', { name: topic.title }),
  ).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).toBe(
    nav,
  );
  expect(screen.getByRole('main')).toBe(main);
  expect(within(nav).getByRole('link', { name: 'Kho chủ đề' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  fireEvent.click(within(nav).getByRole('link', { name: 'Ôn cá nhân' }));
  expect(
    await screen.findByText('Bạn chưa lưu mục kiến thức nào.'),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'Mở thẻ của tôi' })).toHaveAttribute(
    'href',
    '/decks',
  );
  expect(
    screen.queryByRole('searchbox', { name: 'Tìm trong kiến thức đã lưu' }),
  ).toBeNull();
  expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).toBe(
    nav,
  );

  fireEvent.click(within(nav).getByRole('link', { name: 'Lịch sử' }));
  expect(
    await screen.findByRole('heading', { name: 'Lịch sử luyện tập' }),
  ).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).toBe(
    nav,
  );
});

it('opens only the deck of the guest trial from the catalog', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me')
      return response({
        kind: 'guest',
        guest: { sessionId: 'trial-id', status: 'active' },
      });
    if (path === '/sessions/trial-id')
      return response({ deckVersionId: topic.versionId });
    if (path === '/topic-versions/deck-version') return response(detail);
    throw new Error(`Unexpected GET ${path}`);
  });
  open('/topics');
  expect(
    await screen.findByRole('heading', { name: topic.title }),
  ).toBeVisible();
  expect(get.mock.calls.map(([path]) => path)).toEqual([
    '/auth/me',
    '/sessions/trial-id',
    '/topic-versions/deck-version',
  ]);
  expect(screen.queryByLabelText('Trình độ')).toBeNull();
});

it.each([true, false])(
  'updates the bookmark immediately without a spinner while save succeeds=%s',
  async (succeeds) => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return response(user);
      if (path === '/topic-versions/deck-version') return response(detail);
      if (path === '/topic-versions/deck-version/knowledge')
        return response({ items: [word] });
      if (path === '/me/saved-items') return response({ items: [] });
      throw new Error('Unexpected GET ' + path);
    });
    let finish = () => {};
    const gate = new Promise((resolve) => {
      finish = () => resolve(null);
    });
    const post = vi.spyOn(api, 'post').mockImplementation(async () => {
      await gate;
      if (!succeeds)
        throw new ApiError({ code: 'TIMEOUT', status: 0, message: 'Timeout' });
      return response(saved);
    });
    open('/topics/deck-version');
    const bookmark = await screen.findByRole('button', {
      name: 'Lưu ' + word.expression,
    });
    await waitFor(() => expect(bookmark).toBeEnabled());
    fireEvent.click(bookmark);
    expect(bookmark).toHaveAttribute('aria-pressed', 'true');
    expect(bookmark).toHaveAccessibleName('Bỏ lưu ' + word.expression);
    expect(bookmark).not.toHaveAttribute('aria-busy');
    expect(bookmark.querySelector('.ck-button__spinner')).toBeNull();
    expect(bookmark.querySelector('path')).toHaveAttribute(
      'fill',
      'currentColor',
    );
    fireEvent.click(bookmark);
    expect(post).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Đã lưu' })).toBeDisabled();
    await act(async () => {
      finish();
      await gate;
    });
    expect(screen.getByRole('button', { name: 'Đã lưu' })).toBeEnabled();
    expect(bookmark).toHaveAttribute('aria-pressed', String(succeeds));
    if (!succeeds)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Chưa xác nhận được kết quả',
      );
  },
);

it('retries an uncertain save with the same key and unsaves using the saved-item version', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/knowledge/knowledge?versionId=word-old')
      return response(word);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error(`Unexpected GET ${path}`);
  });
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(
      new ApiError({ code: 'TIMEOUT', status: 0, message: 'Timeout' }),
    )
    .mockImplementationOnce(async () => response(saved));
  const remove = vi
    .spyOn(api, 'delete')
    .mockImplementation(async () => response(null));
  open('/topics/deck-version');
  expect(await screen.findByText('Cho tôi cà phê.')).toBeVisible();
  const save = screen.getByRole('button', { name: `Lưu ${word.expression}` });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Chưa xác nhận được kết quả',
  );
  fireEvent.click(save);
  const unsave = await screen.findByRole('button', {
    name: `Bỏ lưu ${word.expression}`,
  });
  expect(post.mock.calls[0]?.slice(0, 2)).toEqual([
    '/me/saved-items',
    { knowledgeVersionId: 'word-old', deckVersionId: 'deck-version' },
  ]);
  expect(post.mock.calls[0]?.[2]?.idempotencyKey).toBeTruthy();
  expect(post.mock.calls[1]?.[2]?.idempotencyKey).toBe(
    post.mock.calls[0]?.[2]?.idempotencyKey,
  );
  fireEvent.click(unsave);
  expect(
    await screen.findByRole('button', { name: `Lưu ${word.expression}` }),
  ).toBeEnabled();
  expect(remove.mock.calls[0]?.[0]).toBe(
    '/me/saved-items/saved-item?expectedVersion=3',
  );
});

it.each(['/topics/deck-version', '/saved'])(
  'shows the reading, meaning and bilingual examples together on %s',
  async (path) => {
    vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/auth/me') return response(user);
      if (url === '/topic-versions/deck-version') return response(detail);
      if (url === '/topic-versions/deck-version/knowledge')
        return response({ items: [word] });
      if (url === '/me/saved-items') return response({ items: [saved] });
      throw new Error('Unexpected GET ' + url);
    });
    open(path);
    const heading = await screen.findByRole('heading', {
      name: word.expression,
    });
    const card = heading.closest('article');
    if (!card) throw new Error('Missing knowledge card');
    for (const text of [
      word.reading,
      word.meaning,
      word.examples[0].japanese,
      word.examples[0].vietnamese,
    ]) {
      expect(within(card).getByText(text)).toBeVisible();
    }
  },
);

it('reloads on a version conflict and removes only against the updated version', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/me/saved-items') {
      const reloaded =
        get.mock.calls.filter(([url]) => url === path).length > 1;
      return response({ items: [{ ...saved, version: reloaded ? 8 : 3 }] });
    }
    throw new Error(`Unexpected GET ${path}`);
  });
  const remove = vi
    .spyOn(api, 'delete')
    .mockRejectedValueOnce(
      new ApiError({ code: 'VERSION_CONFLICT', status: 409, message: 'Stale' }),
    )
    .mockImplementationOnce(async () => response(null));
  open('/saved');
  const button = await screen.findByRole('button', {
    name: `Bỏ lưu ${word.expression}`,
  });
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Trạng thái đã thay đổi',
  );
  await waitFor(() => {
    expect(
      get.mock.calls.filter(([url]) => url === '/me/saved-items'),
    ).toHaveLength(2);
  });
  fireEvent.click(button);
  expect(
    await screen.findByText('Bạn chưa lưu mục kiến thức nào.'),
  ).toBeVisible();
  expect(remove.mock.calls.map(([path]) => path)).toEqual([
    '/me/saved-items/saved-item?expectedVersion=3',
    '/me/saved-items/saved-item?expectedVersion=8',
  ]);
  expect(remove.mock.calls[0]?.[1]?.idempotencyKey).not.toBe(
    remove.mock.calls[1]?.[1]?.idempotencyKey,
  );
});

it.each([
  ['NETWORK_ERROR', 0],
  ['SERVICE_UNAVAILABLE', 503],
])('lets the reader retry source details after %s', async (code, status) => {
  let attempts = 0;
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/me/saved-items') return response({ items: [saved] });
    if (path === '/me/saved-items/saved-item/sources') {
      return response({
        items: [
          {
            deckVersionId: 'deck-version',
            knowledgeVersionId: 'word-old',
            createdAt: '2026-11-15T00:00:00Z',
          },
        ],
      });
    }
    if (path === '/topic-versions/deck-version') {
      if (++attempts === 1)
        throw new ApiError({
          code,
          status,
          message: 'Không tải được thông tin nguồn.',
        });
      return response(detail);
    }
    throw new Error(`Unexpected GET ${path}`);
  });
  open('/saved');
  fireEvent.click(
    await screen.findByRole('button', {
      name: `Xem nguồn: ${word.expression}`,
    }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Nguồn đã lưu' });
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Không tải được thông tin nguồn.',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
  expect(
    await within(dialog).findByRole('link', { name: 'Xem bản nguồn' }),
  ).toHaveAttribute(
    'href',
    '/topics/deck-version?knowledge=knowledge&revision=word-old',
  );
  expect(attempts).toBe(2);
});

it.each([403, 404])(
  'keeps the source record when access to its topic returns %s',
  async (status) => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return response(user);
      if (path === '/me/saved-items') return response({ items: [saved] });
      if (path === '/me/saved-items/saved-item/sources') {
        return response({
          items: [
            {
              deckVersionId: 'deck-version',
              knowledgeVersionId: 'word-old',
              createdAt: '2026-11-15T00:00:00Z',
            },
          ],
        });
      }
      throw new ApiError({
        code: 'RESOURCE_NOT_FOUND',
        status,
        message: 'Không có quyền đọc nguồn.',
      });
    });
    open('/saved');
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Xem nguồn: ${word.expression}`,
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Nguồn đã lưu' });
    expect(
      await within(dialog).findByText(
        'Học liệu nguồn hiện không còn khả dụng với quyền truy cập của bạn.',
      ),
    ).toBeVisible();
    expect(
      within(dialog).queryByRole('link', { name: 'Xem bản nguồn' }),
    ).toBeNull();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  },
);

it('paginates sources and opens a knowledge item from the original revision', async () => {
  const source = {
    deckVersionId: 'deck-version',
    knowledgeVersionId: 'word-old',
    createdAt: '2026-11-15T00:00:00Z',
  };
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/me/saved-items') return response({ items: [saved] });
    if (path === '/me/saved-items/saved-item/sources')
      return response({ items: [source], nextCursor: 'next-src' });
    if (path === '/me/saved-items/saved-item/sources?cursor=next-src')
      return response({
        items: [
          { ...source, sessionId: 'trial-id', scenarioVersionId: 'scene' },
        ],
      });
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/knowledge/knowledge?versionId=word-old')
      return response(word);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    throw new Error(`Unexpected GET ${path}`);
  });
  open('/saved');
  fireEvent.click(
    await screen.findByRole('button', {
      name: `Xem nguồn: ${word.expression}`,
    }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Nguồn đã lưu' });
  const link = await within(dialog).findByRole('link', {
    name: 'Xem bản nguồn',
  });
  expect(link).toHaveAttribute(
    'href',
    '/topics/deck-version?knowledge=knowledge&revision=word-old',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xem thêm' }));
  expect(await within(dialog).findByText('Từ phiên luyện nói ·')).toBeVisible();
  expect(
    within(dialog).getAllByRole('link', { name: 'Xem bản nguồn' }),
  ).toHaveLength(2);
  fireEvent.click(link);
  expect(
    await screen.findByRole('heading', { name: 'Kiến thức ở bản nguồn' }),
  ).toBeVisible();
  expect(await screen.findByText('Cho tôi cà phê.')).toBeVisible();
  expect(get.mock.calls.map(([path]) => path)).toContain(
    '/topic-versions/deck-version/knowledge',
  );
});

it('shows Japanese quiz questions and answers, then Vietnamese explanations after submitting', async () => {
  const question = {
    questionVersionId: 'question-v3',
    type: 'multipleChoice',
    prompt: '値段を聞くとき、何と言いますか。',
    options: [
      { id: 'a', text: 'いくらですか。' },
      { id: 'b', text: 'どこですか。' },
    ],
  };
  const explanation = 'Dùng いくらですか để hỏi giá.';
  const attempt = {
    id: 'attempt',
    deckVersionId: topic.versionId,
    status: 'inProgress',
    version: 0,
    questions: [question],
    total: 1,
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/quizzes/attempt') return response(attempt);
    throw new Error('Unexpected GET ' + path);
  });
  const submit = vi.spyOn(api, 'post').mockResolvedValue(
    response({
      ...attempt,
      status: 'submitted',
      score: 1,
      answers: [
        { questionVersionId: question.questionVersionId, optionId: 'a' },
      ],
      results: [
        {
          questionVersionId: question.questionVersionId,
          isCorrect: true,
          correctOptionId: 'a',
          explanation,
          knowledgeVersionIds: [],
        },
      ],
    }),
  );
  open('/topics/' + topic.versionId + '/quiz?attempt=attempt');

  expect(await screen.findByText(question.prompt)).toHaveAttribute(
    'lang',
    'ja',
  );
  expect(screen.getByText(question.options[0].text)).toHaveAttribute(
    'lang',
    'ja',
  );
  expect(screen.queryByText(explanation)).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('radio', { name: question.options[0].text }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
  expect(await screen.findByText(explanation)).toHaveAttribute('lang', 'vi');
  expect(
    screen
      .getAllByText(question.options[0].text)
      .every((node) => node.lang === 'ja'),
  ).toBe(true);
  expect(submit).toHaveBeenCalledOnce();
});

it('separates vocabulary and grammar without mixing their cards', async () => {
  const vocabulary = {
    ...word,
    id: 'station',
    versionId: 'station-v1',
    type: 'vocabulary',
    expression: '駅',
    reading: 'えき',
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [vocabulary, word] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  open('/topics/deck-version');
  expect(await screen.findByText('駅')).toBeVisible();
  expect(
    globalThis.document.querySelector('.ck-classroom__landmark img'),
  ).toHaveAttribute(
    'src',
    expect.stringContaining('/assets/chiikaiwa/pastel-v1/'),
  );
  expect(screen.queryByText(word.expression)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Ngữ pháp' }));
  expect(screen.getByText(word.expression)).toBeVisible();
  expect(screen.queryByText('駅')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Flashcard' })).toHaveAttribute(
    'href',
    '/topics/deck-version/flashcard',
  );
});

it('filters saved knowledge within the selected tab and updates after unsaving', async () => {
  const vocabulary = {
    ...word,
    id: 'station',
    versionId: 'station-v1',
    type: 'vocabulary',
    expression: '駅',
    reading: 'えき',
  };
  const unsaved = { ...vocabulary, id: 'train', expression: '電車' };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [vocabulary, unsaved, word] });
    if (path === '/me/saved-items')
      return response({
        items: [
          saved,
          { ...saved, id: 'saved-station', knowledge: vocabulary },
        ],
      });
    throw new Error('Unexpected GET ' + path);
  });
  vi.spyOn(api, 'delete').mockResolvedValue(response(null));
  open('/topics/deck-version');
  expect(await screen.findByText('電車')).toBeVisible();
  const filter = screen.getByRole('button', { name: 'Đã lưu' });
  await waitFor(() => expect(filter).toBeEnabled());
  fireEvent.click(filter);
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('駅')).toBeVisible();
  expect(screen.queryByText('電車')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Ngữ pháp' }));
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(word.expression)).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Bỏ lưu ' + word.expression }),
  );
  expect(
    await screen.findByText('Chưa có kiến thức đã lưu ở tab này.'),
  ).toBeVisible();
  expect(screen.queryByText(word.expression)).not.toBeInTheDocument();
  fireEvent.click(filter);
  expect(screen.getByText(word.expression)).toBeVisible();
  expect(filter).toHaveAttribute('aria-pressed', 'false');
});

it('flips a topic card only after reveal and sends the server review ticket unchanged', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/knowledge/knowledge?versionId=word-old')
      return response(word);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  const post = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/study/cards/query')
      return response({
        items: [
          {
            cardKey: 'knowledge:' + word.id,
            front: word.expression,
            contentVersionId: word.versionId,
            progress: { state: 'new' },
          },
        ],
      });
    if (path === '/study/cards/reveal')
      return response({
        back: 'Nghĩa và ví dụ đã xác nhận',
        reviewTicket: 'signed-ticket',
        preview: [1, 2, 3].map((rating) => ({
          rating,
          dueAt: '2026-12-02T00:00:00Z',
        })),
      });
    if (path === '/study/reviews')
      return response({
        progress: { state: 'learning', dueAt: '2026-12-02T00:00:00Z' },
      });
    throw new Error('Unexpected POST ' + path + JSON.stringify(body));
  });
  open('/topics/deck-version/flashcard');
  expect(await screen.findByLabelText('Mới: 1')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /^Again/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mở đáp án' }));
  expect(await screen.findByText('Nghĩa và ví dụ đã xác nhận')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Good/ }));
  await waitFor(() =>
    expect(
      post.mock.calls.some(
        ([path, body]) =>
          path === '/study/reviews' &&
          typeof body === 'object' &&
          body !== null &&
          'reviewTicket' in body &&
          body.reviewTicket === 'signed-ticket' &&
          'rating' in body &&
          body.rating === 3,
      ),
    ).toBe(true),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Xem mặt trước' }));
  expect(await screen.findByLabelText('Đang học: 1')).toBeVisible();
});

it('preserves the current quiz draft across topic study tabs without submitting', async () => {
  const quiz = {
    id: 'draft-quiz',
    deckVersionId: 'deck-version',
    status: 'inProgress',
    version: 0,
    total: 2,
    questions: [0, 1].map((i) => ({
      questionVersionId: 'q' + i,
      type: 'multipleChoice',
      prompt: '質問' + i,
      options: [
        { id: 'a', text: '駅' },
        { id: 'b', text: '電車' },
      ],
    })),
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/quizzes/draft-quiz') return response(quiz);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/knowledge/knowledge?versionId=word-old')
      return response(word);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  const post = vi.spyOn(api, 'post');
  open('/topics/deck-version/quiz?attempt=draft-quiz');
  fireEvent.click(await screen.findByRole('radio', { name: '駅' }));
  fireEvent.click(screen.getByRole('button', { name: 'Câu 2, chưa trả lời' }));
  fireEvent.click(screen.getByRole('radio', { name: '電車' }));
  fireEvent.click(screen.getByRole('link', { name: 'Kiến thức' }));
  await screen.findByText(word.expression);
  fireEvent.click(screen.getByRole('link', { name: 'Quiz' }));
  expect(screen.getByRole('radio', { name: '電車' })).toBeChecked();
  expect(
    screen.getByRole('button', { name: 'Câu 1, đã trả lời' }),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Câu 2, đã trả lời' }),
  ).toBeVisible();
  expect(post).not.toHaveBeenCalled();
});

it.each(['inProgress', 'submitted'])(
  'restores the session summary link from a %s quiz after a fresh page load',
  async (status) => {
    const sourceSessionId = '507f1f77bcf86cd799439014';
    const quiz = {
      id: 'reloaded',
      deckVersionId: 'deck-version',
      sourceSessionId,
      status,
      version: 1,
      total: 1,
      score: 1,
      questions: [
        {
          questionVersionId: 'q',
          type: 'shortAnswer',
          prompt: '駅の読み方は？',
        },
      ],
      answers: [{ questionVersionId: 'q', text: 'えき' }],
      results: [
        {
          questionVersionId: 'q',
          isCorrect: true,
          acceptedAnswers: ['えき'],
          explanation: '駅 đọc là えき.',
          knowledgeVersionIds: [],
        },
      ],
    };
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return response(user);
      if (path === '/quizzes/reloaded') return response(quiz);
      if (path === '/topic-versions/deck-version') return response(detail);
      if (path === `/sessions/${sourceSessionId}/summary`)
        return response({
          session: {
            members: [],
            activeDurationMs: 0,
            deckVersionId: 'deck-version',
          },
          drawnCards: [],
          personal: { sessionId: sourceSessionId, noteVersion: 0, version: 0 },
          savedSources: [],
        });
      throw new Error('Unexpected GET ' + path);
    });
    const post = vi.spyOn(api, 'post');
    open('/topics/deck-version/quiz?attempt=reloaded');
    const back = await screen.findByRole('link', { name: 'Về tổng kết phiên' });
    expect(back).toHaveAttribute(
      'href',
      `/sessions/${sourceSessionId}/summary`,
    );
    fireEvent.click(back);
    expect(
      await screen.findByRole('heading', { name: 'Buổi luyện đã kết thúc' }),
    ).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  },
);

it('keeps an uncertain quiz submission frozen and retries it with the original key', async () => {
  const quiz = {
    id: 'uncertain',
    sourceSessionId: '507f1f77bcf86cd799439014',
    deckVersionId: 'deck-version',
    status: 'inProgress',
    version: 4,
    total: 1,
    questions: [
      { questionVersionId: 'q', type: 'shortAnswer', prompt: '駅の読み方は？' },
    ],
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/quizzes/uncertain') return response(quiz);
    if (path === '/topic-versions/deck-version') return response(detail);
    throw new Error('Unexpected GET ' + path);
  });
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(
      new ApiError({ code: 'TIMEOUT', status: 0, message: 'Timeout' }),
    )
    .mockResolvedValueOnce(
      response({
        ...quiz,
        status: 'submitted',
        score: 1,
        answers: [{ questionVersionId: 'q', text: 'えき' }],
        results: [
          {
            questionVersionId: 'q',
            isCorrect: true,
            acceptedAnswers: ['えき'],
            explanation: '駅 đọc là えき.',
            knowledgeVersionIds: [],
          },
        ],
      }),
    );
  open('/topics/deck-version/quiz?attempt=uncertain');
  fireEvent.change(await screen.findByRole('textbox'), {
    target: { value: 'えき' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Nộp bài' }));
  const retry = await screen.findByRole('button', { name: 'Thử nộp lại' });
  expect(screen.getByRole('textbox')).toBeDisabled();
  fireEvent.click(screen.getByRole('link', { name: 'Về tổng kết phiên' }));
  expect(
    screen.queryByRole('dialog', { name: 'Rời bài quiz?' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'Flashcard' }));
  expect(screen.getByRole('textbox')).toBeInTheDocument();
  fireEvent.click(retry);
  expect(await screen.findByText('駅 đọc là えき.')).toBeVisible();
  expect(post.mock.calls).toHaveLength(2);
  expect(post.mock.calls[1]?.[1]).toEqual(post.mock.calls[0]?.[1]);
  expect(post.mock.calls[1]?.[2]?.idempotencyKey).toBe(
    post.mock.calls[0]?.[2]?.idempotencyKey,
  );
});

it('shows the newly created topic quiz without requesting the same attempt again', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    throw new Error('Unexpected GET ' + path);
  });
  vi.spyOn(api, 'post').mockResolvedValue(
    response({
      id: 'new-attempt',
      deckVersionId: topic.versionId,
      status: 'inProgress',
      version: 0,
      total: 1,
      questions: [
        {
          questionVersionId: 'q1',
          type: 'shortAnswer',
          prompt: '駅の読み方は？',
        },
      ],
    }),
  );
  open('/topics/deck-version/quiz');
  expect(await screen.findByText('駅の読み方は？')).toBeVisible();
  expect(get.mock.calls.some(([path]) => path === '/quizzes/new-attempt')).toBe(
    false,
  );
});

it('reuses topic knowledge and bookmark data but queries study progress when switching tabs', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  const first = {
    cardKey: 'knowledge:' + word.id,
    contentVersionId: word.versionId,
    front: word.expression,
    progress: { state: 'new' },
  };
  let finishPage = () => {};
  const nextPage = new Promise((resolve) => {
    finishPage = () => resolve(null);
  });
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValueOnce(
      response({
        items: [first],
        nextCursor: 'second',
        summary: { total: 2, new: 2, learning: 0, due: 0 },
      }),
    )
    .mockImplementationOnce(async () => {
      await nextPage;
      return response({ items: [{ ...first, cardKey: 'knowledge:next' }] });
    });
  open('/topics/deck-version');
  const bookmark = await screen.findByRole('button', {
    name: 'Lưu ' + word.expression,
  });
  await waitFor(() => expect(bookmark).toBeEnabled());
  fireEvent.click(screen.getByRole('link', { name: 'Flashcard' }));
  await waitFor(() =>
    expect(post.mock.calls[0]?.[0]).toBe('/study/cards/query'),
  );
  expect(await screen.findByText(word.reading)).toBeVisible();
  expect(screen.getByText('Thẻ 1 / 2')).toBeVisible();
  expect(screen.getByLabelText('Mới: 2')).toBeVisible();
  expect(screen.getByLabelText('Đang học: 0')).toBeVisible();
  expect(screen.getByLabelText('Cần ôn: 0')).toBeVisible();
  finishPage();
  expect(await screen.findByText('Thẻ 1 / 2')).toBeVisible();
  expect(get.mock.calls.some(([path]) => path.startsWith('/knowledge/'))).toBe(
    false,
  );
  fireEvent.click(screen.getByRole('link', { name: 'Kiến thức' }));
  expect(
    await screen.findByRole('button', { name: 'Lưu ' + word.expression }),
  ).toBeEnabled();
  for (const url of [
    '/topic-versions/deck-version/knowledge',
    '/me/saved-items',
  ]) {
    expect(get.mock.calls.filter(([path]) => path === url)).toHaveLength(1);
  }
  post.mockImplementationOnce(async () => {
    await new Promise((resolve) => queueMicrotask(() => resolve(null)));
    return response({ items: [first] });
  });
  fireEvent.click(screen.getByRole('link', { name: 'Flashcard' }));
  expect(screen.getByText('Thẻ 1 / 2')).toBeVisible();
  expect(await screen.findByText('Thẻ 1 / 1')).toBeVisible();
});

it('bookmarks the deck source revision while displaying the latest study revision', async () => {
  let confirmSave = () => {};
  const confirmation = new Promise((resolve) => {
    confirmSave = () => resolve(null);
  });
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path === '/knowledge/knowledge?versionId=word-new')
      return response({ ...word, versionId: 'word-new' });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  const post = vi.spyOn(api, 'post').mockImplementation(async (path) => {
    if (path === '/study/cards/query')
      return response({
        items: [
          {
            cardKey: 'knowledge:knowledge',
            front: word.expression,
            contentVersionId: 'word-new',
            progress: { state: 'new' },
          },
        ],
      });
    if (path === '/me/saved-items') {
      await confirmation;
      return response(saved);
    }
    throw new Error('Unexpected POST ' + path);
  });
  open('/topics/deck-version/flashcard');
  const save = await screen.findByRole('button', {
    name: 'Lưu ' + word.expression,
  });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(save).toHaveAttribute('aria-pressed', 'true');
  expect(save).toBeDisabled();
  confirmSave();
  await waitFor(() =>
    expect(
      post.mock.calls.find(([path]) => path === '/me/saved-items')?.[1],
    ).toEqual({
      knowledgeVersionId: 'word-old',
      deckVersionId: 'deck-version',
    }),
  );
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(response(null));
  const unsave = await screen.findByRole('button', {
    name: 'Bỏ lưu ' + word.expression,
  });
  await waitFor(() => expect(unsave).toBeEnabled());
  remove.mockRejectedValueOnce(new Error('Rejected'));
  fireEvent.click(unsave);
  expect(unsave).toHaveAttribute('aria-pressed', 'false');
  expect(unsave).toBeDisabled();
  await waitFor(() => expect(unsave).toHaveAttribute('aria-pressed', 'true'));
  fireEvent.click(unsave);
  await waitFor(() => expect(save).toBeEnabled());
  expect(save).toHaveAttribute('aria-pressed', 'false');
  expect(remove.mock.calls[0]?.[0]).toBe(
    '/me/saved-items/saved-item?expectedVersion=3',
  );
  expect(
    get.mock.calls.filter(([path]) => path === '/me/saved-items'),
  ).toHaveLength(1);
});

it('keeps reading from the revealed answer when metadata cannot be loaded', async () => {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(user);
    if (path === '/topic-versions/deck-version') return response(detail);
    if (path === '/topic-versions/deck-version/knowledge')
      return response({ items: [word] });
    if (path.startsWith('/knowledge/'))
      throw new ApiError({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Không đọc được metadata.',
      });
    if (path === '/me/saved-items') return response({ items: [] });
    throw new Error('Unexpected GET ' + path);
  });
  vi.spyOn(api, 'post').mockImplementation(async (path) => {
    if (path === '/study/cards/query')
      return response({
        items: [
          {
            cardKey: 'knowledge:knowledge',
            front: word.expression,
            contentVersionId: 'word-new',
            progress: { state: 'new' },
          },
        ],
      });
    if (path === '/study/cards/reveal')
      return response({
        back: 'Nghĩa\n\nCách đọc: えき',
        reviewTicket: 'ticket',
        preview: [],
      });
    throw new Error('Unexpected POST ' + path);
  });
  open('/topics/deck-version/flashcard');
  await screen.findByRole('alert');
  fireEvent.click(await screen.findByRole('button', { name: 'Mở đáp án' }));
  expect(await screen.findByText('Cách đọc: えき')).toBeVisible();
});
