import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../../client/src/App.jsx';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';

configure({ asyncUtilTimeout: 5000 });

const admin = {
  kind: 'user',
  user: {
    id: 'admin-owner',
    displayName: 'Quản trị viên',
    role: 'admin',
    status: 'active',
  },
};
const topic = {
  id: 'a'.repeat(24),
  kind: 'deck',
  status: 'published',
  version: 4,
  latestRevision: 2,
  publishedVersionId: 'b'.repeat(24),
  title: 'Tại ga tàu',
  level: 'N4',
  draftPayload: {
    title: 'Tại ga tàu',
    topicKey: 'station',
    level: 'N4',
    description: 'Hỏi giờ tàu và mua vé tại ga.',
    scenarioVersionIds: ['c'.repeat(24)],
    knowledgeVersionIds: ['d'.repeat(24)],
    questionVersionIds: ['e'.repeat(24)],
    landmarkAssetId: 'landmark_station_001',
  },
};

/** @param {unknown} data */
function response(data) {
  return { data, meta: {}, epoch: getIdentityEpoch() };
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
  vi.restoreAllMocks();
});

it('selects and clears a landmark in a topic draft and publishes only on request', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(admin);
    if (path === '/admin/content?kind=deck')
      return response({ items: [topic], nextCursor: null });
    if (path === '/admin/content/' + topic.id) return response(topic);
    throw new Error('Unexpected GET ' + path);
  });
  const patch = vi
    .spyOn(api, 'patch')
    .mockImplementation(async (_path, body) => {
      const { draftPayload, expectedVersion } =
        /** @type {{draftPayload: object, expectedVersion: number}} */ (body);
      return response({ ...topic, draftPayload, version: expectedVersion + 1 });
    });
  const publish = vi.spyOn(api, 'post').mockImplementation(async () =>
    response({
      ...topic,
      draftPayload: {
        ...topic.draftPayload,
        landmarkAssetId: 'landmark_clinic_001',
      },
      version: 6,
    }),
  );
  open('/admin');
  fireEvent.click(await screen.findByRole('link', { name: 'Quản lý chủ đề' }));
  fireEvent.click(await screen.findByRole('link', { name: topic.title }));
  expect(
    await screen.findByRole('heading', { name: 'Chỉnh sửa chủ đề' }),
  ).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Duyệt thư viện' }));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm landmark' }), {
    target: { value: 'landmark_clinic_001' },
  });
  const library = screen.getByRole('group', {
    name: 'Landmark trong thư viện',
  });
  expect(within(library).getAllByRole('button')).toHaveLength(1);
  fireEvent.click(
    within(library).getByRole('button', { name: /landmark_clinic_001/u }),
  );
  expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  expect(await screen.findByText('Đã lưu bản nháp.')).toBeVisible();
  expect(patch).toHaveBeenCalledWith(
    '/admin/content/' + topic.id,
    {
      expectedVersion: 4,
      draftPayload: {
        ...topic.draftPayload,
        landmarkAssetId: 'landmark_clinic_001',
      },
    },
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
  expect(publish).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Xuất bản' }));
  expect(await screen.findByText('Đã xuất bản chủ đề.')).toBeVisible();
  expect(publish).toHaveBeenCalledWith(
    '/admin/content/' + topic.id + '/publish',
    { expectedVersion: 5 },
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Dùng landmark tự động' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  expect(await screen.findByText('Đã lưu bản nháp.')).toBeVisible();
  const lastSave = /** @type {{ draftPayload: Record<string, unknown> }} */ (
    patch.mock.calls.at(-1)?.[1]
  );
  expect(lastSave.draftPayload).not.toHaveProperty('landmarkAssetId');
  expect(lastSave.draftPayload.scenarioVersionIds).toEqual(
    topic.draftPayload.scenarioVersionIds,
  );
  expect(get).toHaveBeenCalledWith(
    '/admin/content?kind=deck',
    expect.any(Object),
  );
});

it('uses a published-only topic as the base for a new landmark draft', async () => {
  const { draftPayload: publishedPayload, ...item } = topic;
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(admin);
    if (path === '/admin/content/' + topic.id) {
      return response({ ...item, publishedPayload });
    }
    throw new Error('Unexpected GET ' + path);
  });
  const patch = vi
    .spyOn(api, 'patch')
    .mockImplementation(async (_path, body) => {
      const { draftPayload } = /** @type {{draftPayload: object}} */ (body);
      return response({ ...item, draftPayload, version: 5 });
    });

  open('/admin/content/topics/' + topic.id);
  expect(await screen.findByRole('textbox', { name: 'Mã chủ đề' })).toHaveValue(
    'station',
  );
  expect(screen.getByRole('textbox', { name: 'Mô tả' })).toHaveValue(
    publishedPayload.description,
  );
  expect(screen.getByRole('button', { name: 'Lưu bản nháp' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Duyệt thư viện' }));
  const library = screen.getByRole('group', {
    name: 'Landmark trong thư viện',
  });
  fireEvent.click(
    within(library).getByRole('button', { name: /landmark_clinic_001/u }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  expect(await screen.findByText('Đã lưu bản nháp.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeEnabled();
  expect(patch).toHaveBeenCalledWith(
    '/admin/content/' + topic.id,
    {
      expectedVersion: 4,
      draftPayload: {
        ...publishedPayload,
        landmarkAssetId: 'landmark_clinic_001',
      },
    },
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
});

it.each([
  { outcome: 'HTTP 503', status: 503, code: 'SERVICE_UNAVAILABLE' },
  { outcome: 'HTTP 502', status: 502, code: 'HTTP_502' },
  { outcome: 'HTTP 504', status: 504, code: 'HTTP_504' },
  { outcome: 'malformed 2xx envelope', status: 201, code: 'INVALID_RESPONSE' },
  { outcome: 'malformed 2xx data', status: 201, code: null },
])(
  'creates a topic with a filtered landmark and retains the same request after $outcome',
  async ({ status, code }) => {
    const draft = {
      title: 'Mua sắm cuối tuần',
      topicKey: 'shopping',
      level: 'N5',
      description: 'Luyện hỏi giá cửa hàng.',
      landmarkAssetId: 'landmark_clinic_001',
    };
    const created = {
      ...topic,
      status: 'draft',
      version: 1,
      draftPayload: draft,
    };
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return response(admin);
      if (path === '/admin/content/' + topic.id) return response(created);
      throw new Error('Unexpected GET ' + path);
    });
    const post = vi.spyOn(api, 'post');
    if (code) {
      post.mockRejectedValueOnce(
        new ApiError({ status, code, message: 'Lỗi tạm thời.' }),
      );
    } else {
      post.mockImplementationOnce(async () => response({ version: 1 }));
    }
    post.mockImplementationOnce(async () => response(created));

    open('/admin/content/topics/new');
    fireEvent.change(
      await screen.findByRole('textbox', { name: 'Tên chủ đề' }),
      {
        target: { value: draft.title },
      },
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Mã chủ đề' }), {
      target: { value: draft.topicKey },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Mô tả' }), {
      target: { value: draft.description },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt thư viện' }));
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Danh mục landmark' }),
      {
        target: { value: 'clinic' },
      },
    );
    const catalog = screen.getByRole('group', {
      name: 'Landmark trong thư viện',
    });
    expect(within(catalog).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(
      within(catalog).getByRole('button', { name: /landmark_clinic_001/u }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Tên chủ đề' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lưu lại' }));
    expect(
      await screen.findByRole('heading', { name: 'Chỉnh sửa chủ đề' }),
    ).toBeVisible();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenNthCalledWith(
      1,
      '/admin/content',
      { kind: 'deck', draftPayload: draft },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(post.mock.calls[1]?.slice(0, 2)).toEqual(
      post.mock.calls[0]?.slice(0, 2),
    );
    expect(post.mock.calls[1]?.[2]?.idempotencyKey).toBe(
      post.mock.calls[0]?.[2]?.idempotencyKey,
    );
  },
);

it('preserves input after a version conflict until the administrator requests a reload', async () => {
  let current = topic;
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') return response(admin);
    if (path === '/admin/content/' + topic.id) return response(current);
    throw new Error('Unexpected GET ' + path);
  });
  vi.spyOn(api, 'patch').mockRejectedValue(
    new ApiError({
      status: 409,
      code: 'VERSION_CONFLICT',
      message: 'Xung đột phiên bản.',
    }),
  );
  open('/admin/content/topics/' + topic.id);
  const title = await screen.findByRole('textbox', { name: 'Tên chủ đề' });
  fireEvent.change(title, { target: { value: 'Bản chỉnh sửa cục bộ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(title).toHaveValue('Bản chỉnh sửa cục bộ');
  current = {
    ...topic,
    version: 5,
    draftPayload: { ...topic.draftPayload, title: 'Bản từ máy chủ' },
  };
  fireEvent.click(screen.getByRole('button', { name: 'Tải bản mới' }));
  expect(await screen.findByDisplayValue('Bản từ máy chủ')).toBeVisible();
});

it('blocks learner access to the topic editor before making any admin request', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/auth/me') {
      return response({ ...admin, user: { ...admin.user, role: 'learner' } });
    }
    if (path === '/me/coordination') return response({ mode: 'idle' });
    throw new Error('Unexpected GET ' + path);
  });
  open('/admin/content/topics/new');
  expect(
    await screen.findByRole('heading', { name: 'Trang chính' }),
  ).toBeVisible();
  expect(get.mock.calls.some(([path]) => path.startsWith('/admin/'))).toBe(
    false,
  );
});
