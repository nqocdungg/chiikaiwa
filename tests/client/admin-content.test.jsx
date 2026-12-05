import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { getIdentityEpoch } from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';
import { validateDraftFormClient } from '../../client/src/features/admin/admin-content-validation.js';

configure({ asyncUtilTimeout: 5000 });

const ADMIN_ME = {
  kind: 'user',
  user: {
    id: '507f1f77bcf86cd799439033',
    email: 'admin@chiikaiwa.vn',
    displayName: 'Quản trị viên',
    role: 'admin',
    status: 'active',
    version: 0,
  },
};

const KNOWLEDGE_VERSION_ID = '507f1f77bcf86cd799439101';
const QUESTION_VERSION_IDS = [
  '507f1f77bcf86cd799439201',
  '507f1f77bcf86cd799439202',
  '507f1f77bcf86cd799439203',
];
const SCENARIO_VERSION_ID = '507f1f77bcf86cd799439301';

/** @param {unknown} data @param {string | null} [idempotencyKey] */
function ok(data, idempotencyKey = null) {
  return {
    data,
    meta: { requestId: 'fe011-test', serverTime: '2026-11-28T10:00:00.000Z' },
    epoch: getIdentityEpoch(),
    idempotencyKey,
  };
}

/** @param {string} path */
function openApp(path) {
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

describe('FE-011 / FE-012 Admin SC-19 Content Management', () => {
  it('blocks learner and guest accounts from /admin routes and never calls /admin/content', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValueOnce(
      ok({
        kind: 'user',
        user: {
          id: 'u1',
          email: 'learner@test.com',
          displayName: 'Học viên',
          role: 'learner',
          status: 'active',
          version: 0,
        },
      }),
    );

    openApp('/admin/content/new');

    expect(
      await screen.findByRole('heading', { name: 'Trang chính' }),
    ).toBeVisible();
    expect(
      getSpy.mock.calls.some(([p]) => String(p).startsWith('/admin')),
    ).toBe(false);

    cleanup();
    vi.restoreAllMocks();

    const guestGetSpy = vi.spyOn(api, 'get').mockResolvedValueOnce(
      ok({
        kind: 'guest',
        guest: { status: 'active', sessionId: '507f1f77bcf86cd799439011' },
      }),
    );

    openApp('/admin/content');
    expect(
      await screen.findByRole('heading', { name: 'Nhập mã mời' }),
    ).toBeVisible();
    expect(
      guestGetSpy.mock.calls.some(([p]) => String(p).startsWith('/admin')),
    ).toBe(false);
  });

  it('lists, filters, resets cursor on filter change, and paginates admin content', async () => {
    const deckItem = {
      id: '607f1f77bcf86cd799439001',
      kind: 'deck',
      status: 'published',
      latestRevision: 2,
      version: 3,
      publishedVersionId: '607f1f77bcf86cd799439901',
      level: 'N5',
      title: 'Ở quán cà phê',
      updatedAt: '2026-11-28T09:00:00.000Z',
    };
    const scenarioItem = {
      id: '607f1f77bcf86cd799439002',
      kind: 'scenario',
      status: 'draft',
      latestRevision: 0,
      version: 0,
      publishedVersionId: null,
      draftPayload: { title: 'Gọi đồ uống nóng' },
      updatedAt: '2026-11-28T08:00:00.000Z',
    };

    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === '/admin/content?limit=20') {
        return ok({ items: [deckItem], nextCursor: 'cursor-p2' });
      }
      if (path === '/admin/content?limit=20&cursor=cursor-p2') {
        return ok({ items: [scenarioItem], nextCursor: null });
      }
      if (path === '/admin/content?kind=scenario&limit=20') {
        return ok({ items: [scenarioItem], nextCursor: null });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    openApp('/admin/content');

    expect(await screen.findByText('Ở quán cà phê')).toBeVisible();
    expect(screen.getByText('v3')).toBeVisible();
    expect(screen.getByText('rev 2')).toBeVisible();
    expect(screen.queryByText(/PHIÊN BẢN MẪU/i)).toBeNull();
    expect(screen.queryByText(/Về trang người học/i)).toBeNull();

    // Load next cursor page
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(await screen.findByText('Gọi đồ uống nóng')).toBeVisible();

    expect(screen.queryByText('Ở quán cà phê')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Trước' }));
    expect(await screen.findByText('Ở quán cà phê')).toBeVisible();
    // Switch kind to scenario -> disables level filter and queries without cursor/level
    fireEvent.change(screen.getByLabelText('Loại học liệu'), {
      target: { value: 'scenario' },
    });

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(
        '/admin/content?kind=scenario&limit=20',
        expect.any(Object),
      );
    });
    expect(screen.getByLabelText('Trình độ (Bộ chủ đề)')).toBeDisabled();
    expect(screen.queryByText('Ở quán cà phê')).toBeNull();
  });

  it('keeps the current page on a failed transition and retries its cursor', async () => {
    const list = {
      items: [{ id: 'one', kind: 'deck', title: 'Trang đầu' }],
      nextCursor: 'second',
    };
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValueOnce(ok(ADMIN_ME))
      .mockResolvedValueOnce(ok(list))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(ok({ items: [], nextCursor: null }));
    openApp('/admin/content');
    fireEvent.click(await screen.findByRole('button', { name: 'Sau' }));
    await screen.findByRole('alert');
    expect(screen.getByText('Trang đầu')).toBeVisible();
    expect(screen.getByText('Trang 1')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    await screen.findByText('Trang 2');
    expect(get.mock.calls[2][0]).toBe(get.mock.calls[3][0]);
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
  });

  it('ignores a late cursor response after switching filters', async () => {
    const releasePage = new EventTarget();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path.includes('cursor=')) {
        await new Promise((resolve) =>
          releasePage.addEventListener('ready', resolve, { once: true }),
        );
        return ok({
          items: [{ id: 'late', kind: 'deck', title: 'Bộ trả về muộn' }],
          nextCursor: 'obsolete',
        });
      }
      if (path.includes('kind=scenario'))
        return ok({
          items: [
            {
              id: 's',
              kind: 'scenario',
              draftPayload: { title: 'Tình huống mới' },
            },
          ],
          nextCursor: null,
        });
      return ok({
        items: [{ id: 'd', kind: 'deck', title: 'Bộ ban đầu' }],
        nextCursor: 'old',
      });
    });
    openApp('/admin/content');
    fireEvent.click(await screen.findByRole('button', { name: 'Sau' }));
    fireEvent.change(screen.getByLabelText('Loại học liệu'), {
      target: { value: 'scenario' },
    });
    expect(await screen.findByText('Tình huống mới')).toBeVisible();
    await act(async () => {
      releasePage.dispatchEvent(new Event('ready'));
    });
    expect(screen.queryByText('Bộ trả về muộn')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
  });

  it.each(['draftPayload', 'publishedPayload'])(
    'keeps the landmark and references from %s when editing one deck field',
    async (source) => {
      const payload = {
        title: 'Tên bộ hiện có',
        topicKey: 'clinic',
        level: 'N3',
        description: 'Mô tả hiện có',
        landmarkAssetId: 'landmark_clinic_001',
        scenarioVersionIds: [SCENARIO_VERSION_ID],
        knowledgeVersionIds: [KNOWLEDGE_VERSION_ID],
        questionVersionIds: QUESTION_VERSION_IDS,
      };
      const item = {
        id: '507f1f77bcf86cd799439300',
        kind: 'deck',
        version: 4,
        latestRevision: 1,
        status: 'published',
        publishedPayload: { ...payload, title: 'Tên cũ' },
        [source]: payload,
      };
      vi.spyOn(api, 'get').mockImplementation(async (path) => {
        if (path === '/auth/me') return ok(ADMIN_ME);
        if (path === '/admin/content/' + item.id) return ok(item);
        return ok({ items: [], nextCursor: null });
      });
      const patch = vi.spyOn(api, 'patch').mockResolvedValue(
        ok({
          ...item,
          version: 5,
          draftPayload: { ...payload, title: 'Tên mới' },
        }),
      );
      openApp('/admin/content/' + item.id);
      expect(await screen.findByDisplayValue(payload.title)).toBeVisible();
      expect(
        screen.getByText(payload.landmarkAssetId, {
          selector: '.ck-admin-landmarks__summary small',
        }),
      ).toBeVisible();
      fireEvent.change(screen.getByLabelText(/Tên bộ chủ đề/), {
        target: { value: 'Tên mới' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
      await waitFor(() =>
        expect(patch).toHaveBeenCalledWith(
          '/admin/content/' + item.id,
          {
            expectedVersion: 4,
            draftPayload: { ...payload, title: 'Tên mới' },
          },
          expect.any(Object),
        ),
      );
      await screen.findByText(/Đã lưu bản nháp/);
      fireEvent.click(
        screen.getByRole('button', { name: 'Dùng landmark tự động' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
      const automatic = { ...payload, title: 'Tên mới' };
      Reflect.deleteProperty(automatic, 'landmarkAssetId');
      await waitFor(() =>
        expect(patch).toHaveBeenLastCalledWith(
          '/admin/content/' + item.id,
          {
            expectedVersion: 5,
            draftPayload: automatic,
          },
          expect.any(Object),
        ),
      );
    },
  );

  it('preserves exact option identifiers when matching the correct answer', () => {
    const question = {
      type: 'multipleChoice',
      prompt: 'Q',
      explanation: 'E',
      options: [
        { id: ' a ', text: 'A' },
        { id: 'a', text: 'B' },
      ],
      correctOptionId: ' a ',
    };
    expect(validateDraftFormClient('question', question)).toEqual({});
    expect(
      validateDraftFormClient('question', {
        ...question,
        correctOptionId: 'a ',
      }),
    ).toHaveProperty(['draftPayload.correctOptionId']);
  });

  it('creates draft payloads matching 06 §7.2 for knowledge, question, scenario, and deck without non-contract deck fields', async () => {
    const knowledgeRef = {
      id: '507f1f77bcf86cd799439100',
      kind: 'knowledge',
      status: 'published',
      latestRevision: 1,
      version: 1,
      publishedVersionId: KNOWLEDGE_VERSION_ID,
      draftPayload: {
        type: 'vocabulary',
        expression: 'コーヒー',
        meaning: 'Cà phê',
        examples: [
          { japanese: 'コーヒーをください。', vietnamese: 'Cho tôi cà phê.' },
        ],
      },
    };
    const questionRefs = QUESTION_VERSION_IDS.map((verId, idx) => ({
      id: `507f1f77bcf86cd79943921${idx}`,
      kind: 'question',
      status: 'published',
      latestRevision: 1,
      version: 1,
      publishedVersionId: verId,
      draftPayload: {
        type: 'multipleChoice',
        prompt: `Câu hỏi ${idx + 1}`,
      },
    }));
    const scenarioRef = {
      id: '507f1f77bcf86cd799439300',
      kind: 'scenario',
      status: 'published',
      latestRevision: 1,
      version: 1,
      publishedVersionId: SCENARIO_VERSION_ID,
      draftPayload: { title: 'Tình huống gọi món' },
    };

    const createdDocs = new Map();

    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === '/admin/content?kind=scenario&limit=50') {
        return ok({ items: [scenarioRef], nextCursor: null });
      }
      if (path === '/admin/content?kind=knowledge&limit=50') {
        return ok({ items: [knowledgeRef], nextCursor: null });
      }
      if (path === '/admin/content?kind=question&limit=50') {
        return ok({ items: questionRefs, nextCursor: null });
      }
      if (path.startsWith('/admin/content/')) {
        const id = path.split('/').pop();
        return ok(createdDocs.get(id));
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    const postSpy = vi
      .spyOn(api, 'post')
      .mockImplementation(async (path, rawBody) => {
        const body =
          /** @type {{ kind: string, draftPayload: Record<string, any> }} */ (
            rawBody
          );
        if (path === '/admin/content') {
          const id = `new-${createdDocs.size + 1}`.padEnd(24, '0');
          const created = {
            id,
            kind: body.kind,
            status: 'draft',
            latestRevision: 0,
            version: 0,
            publishedVersionId: null,
            draftPayload: body.draftPayload,
            ...(body.kind === 'deck'
              ? {
                  level: body.draftPayload.level,
                  title: body.draftPayload.title,
                }
              : {}),
          };
          createdDocs.set(id, created);
          return ok(created, 'k-create');
        }
        throw new Error(`Unexpected POST ${path}`);
      });

    // 1. Deck form respects 06 §7.2 (no Japanese title, no N5-N4, no status select)
    openApp('/admin/content/new');
    expect(
      await screen.findByLabelText(/Tên bộ chủ đề \(title\)/),
    ).toBeVisible();
    expect(screen.queryByLabelText(/Tên tiếng Nhật/i)).toBeNull();
    expect(screen.queryByRole('option', { name: 'N5-N4' })).toBeNull();
    expect(screen.queryByLabelText(/^Trạng thái/)).toBeNull();

    fireEvent.change(screen.getByLabelText(/Tên bộ chủ đề \(title\)/), {
      target: { value: 'Ở quán cà phê' },
    });
    fireEvent.change(screen.getByLabelText(/Mã chủ đề \(topicKey\)/), {
      target: { value: 'cafe' },
    });
    fireEvent.change(screen.getByLabelText(/Trình độ \(level\)/), {
      target: { value: 'N4' },
    });
    fireEvent.change(screen.getByLabelText(/Mô tả bộ chủ đề \(description\)/), {
      target: { value: 'Luyện gọi đồ uống' },
    });

    const addButtons = await screen.findAllByRole('button', { name: 'Thêm' });
    expect(screen.getByText('Tên bản nháp: Tình huống gọi món')).toBeVisible();
    fireEvent.click(addButtons[0]); // attach scenarioRef

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/admin/content',
        {
          kind: 'deck',
          draftPayload: {
            title: 'Ở quán cà phê',
            topicKey: 'cafe',
            level: 'N4',
            description: 'Luyện gọi đồ uống',
            scenarioVersionIds: [SCENARIO_VERSION_ID],
            knowledgeVersionIds: [],
            questionVersionIds: [],
          },
        },
        expect.any(Object),
      );
    });

    // 2. Knowledge form
    cleanup();
    openApp('/admin/content/new');
    fireEvent.click(await screen.findByRole('button', { name: /Kiến thức/i }));
    fireEvent.change(
      screen.getByLabelText(/Biểu thức \/ từ vựng tiếng Nhật \(expression\)/),
      { target: { value: 'お願いします' } },
    );
    fireEvent.change(screen.getByLabelText(/Cách đọc \(reading — tùy chọn\)/), {
      target: { value: 'おねがいします' },
    });
    fireEvent.change(
      screen.getByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
      { target: { value: 'Xin vui lòng' } },
    );
    fireEvent.change(screen.getByLabelText(/Câu tiếng Nhật \(ví dụ 1\)/), {
      target: { value: 'お水をお願いします。' },
    });
    fireEvent.change(screen.getByLabelText(/Nghĩa tiếng Việt \(ví dụ 1\)/), {
      target: { value: 'Cho tôi xin nước lọc.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/admin/content',
        {
          kind: 'knowledge',
          draftPayload: {
            type: 'vocabulary',
            expression: 'お願いします',
            reading: 'おねがいします',
            meaning: 'Xin vui lòng',
            examples: [
              {
                japanese: 'お水をお願いします。',
                vietnamese: 'Cho tôi xin nước lọc.',
              },
            ],
          },
        },
        expect.any(Object),
      );
    });

    // 3. Question form (shortAnswer mode)
    cleanup();
    openApp('/admin/content/new');
    fireEvent.click(
      await screen.findByRole('button', { name: /Câu hỏi quiz/i }),
    );
    fireEvent.change(screen.getByLabelText(/Dạng câu hỏi/), {
      target: { value: 'shortAnswer' },
    });
    fireEvent.change(screen.getByLabelText(/Đề bài \/ câu hỏi \(prompt\)/), {
      target: { value: 'Dịch sang tiếng Nhật: Cà phê' },
    });
    fireEvent.change(
      screen.getByLabelText(/Giải thích sau khi nộp \(explanation\)/),
      { target: { value: 'Dùng katakana コーヒー' } },
    );
    fireEvent.change(screen.getByLabelText(/Đáp án #1/), {
      target: { value: 'コーヒー' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/admin/content',
        {
          kind: 'question',
          draftPayload: {
            type: 'shortAnswer',
            prompt: 'Dịch sang tiếng Nhật: Cà phê',
            explanation: 'Dùng katakana コーヒー',
            acceptedAnswers: ['コーヒー'],
            knowledgeVersionIds: [],
          },
        },
        expect.any(Object),
      );
    });

    // 4. Scenario form (objective, roleA, roleB, hints, >= 3 quiz refs)
    cleanup();
    openApp('/admin/content/new');
    fireEvent.click(await screen.findByRole('button', { name: /Tình huống/i }));
    fireEvent.change(screen.getByLabelText(/Tiêu đề tình huống \(title\)/), {
      target: { value: 'Gọi đồ uống' },
    });
    fireEvent.change(screen.getByLabelText(/Bối cảnh chung \(context\)/), {
      target: { value: 'Tại quầy cà phê buổi sáng.' },
    });
    fireEvent.change(
      screen.getByLabelText(/Mục tiêu giao tiếp \(objective\)/),
      { target: { value: 'Đặt đồ uống đúng yêu cầu.' } },
    );
    fireEvent.change(screen.getByLabelText(/Vai A \(roleA\)/), {
      target: { value: 'Khách hàng gọi đồ.' },
    });
    fireEvent.change(screen.getByLabelText(/Vai B \(roleB\)/), {
      target: { value: 'Nhân viên xác nhận đơn.' },
    });
    fireEvent.change(screen.getByLabelText(/Nội dung gợi ý #1/), {
      target: { value: 'ホットでお願いします。' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/admin/content',
        {
          kind: 'scenario',
          draftPayload: {
            title: 'Gọi đồ uống',
            context: 'Tại quầy cà phê buổi sáng.',
            objective: 'Đặt đồ uống đúng yêu cầu.',
            roleA: 'Khách hàng gọi đồ.',
            roleB: 'Nhân viên xác nhận đơn.',
            hints: ['ホットでお願いします。'],
            knowledgeVersionIds: [],
            questionVersionIds: [],
          },
        },
        expect.any(Object),
      );
    });
  });

  it('preserves user inputs when field/reference validation fails and when publishing returns CONTENT_INCOMPLETE', async () => {
    const scenarioDoc = {
      id: '607f1f77bcf86cd799439555',
      kind: 'scenario',
      status: 'draft',
      latestRevision: 0,
      version: 1,
      publishedVersionId: null,
      draftPayload: {
        title: 'Tình huống thử',
        context: 'Bối cảnh',
        objective: 'Mục tiêu',
        roleA: 'Vai A',
        roleB: 'Vai B',
        hints: ['Gợi ý 1'],
        knowledgeVersionIds: [],
        questionVersionIds: [],
      },
    };

    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === `/admin/content/${scenarioDoc.id}`) return ok(scenarioDoc);
      if (path.startsWith('/admin/content?kind=')) {
        return ok({ items: [], nextCursor: null });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    vi.spyOn(api, 'patch').mockRejectedValueOnce(
      new ApiError({
        status: 422,
        code: 'VALIDATION_FAILED',
        message: 'Tham chiếu học liệu không tồn tại hoặc không hợp lệ.',
        details: {
          fields: [
            {
              path: 'draftPayload.questionVersionIds[0]',
              code: 'INVALID_REFERENCE',
              message:
                "Tham chiếu tới phiên bản question '507f1f77bcf86cd799439999' không tồn tại hoặc sai loại học liệu.",
            },
          ],
        },
      }),
    );

    vi.spyOn(api, 'post').mockRejectedValueOnce(
      new ApiError({
        status: 422,
        code: 'CONTENT_INCOMPLETE',
        message: 'Học liệu chưa đủ điều kiện xuất bản.',
        details: {
          fields: [
            {
              path: 'draftPayload.questionVersionIds',
              code: 'THRESHOLD_NOT_MET',
              message:
                'Mỗi tình huống xuất bản phải có tối thiểu 3 câu hỏi quiz.',
            },
          ],
        },
      }),
    );

    openApp(`/admin/content/${scenarioDoc.id}`);
    expect(await screen.findByDisplayValue('Tình huống thử')).toBeVisible();

    // 1. Test publish CONTENT_INCOMPLETE when saved draft lacks 3 questions
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản' }));
    const publishDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(publishDialog).getByRole('button', { name: 'Xác nhận xuất bản' }),
    );

    expect(
      await screen.findByText(
        'Mỗi tình huống xuất bản phải có tối thiểu 3 câu hỏi quiz.',
        { selector: 'li' },
      ),
    ).toBeVisible();
    expect(screen.getByDisplayValue('Tình huống thử')).toBeVisible();

    // 2. Test wrong reference ID on PATCH preserves edited title + bad ID error
    fireEvent.change(screen.getByLabelText(/Tiêu đề tình huống \(title\)/), {
      target: { value: 'Tiêu đề mới chưa mất' },
    });
    const manualInputs = screen.getAllByLabelText(
      'Hoặc nhập/dán versionId thủ công',
    );
    fireEvent.change(manualInputs[1], {
      target: { value: '507f1f77bcf86cd799439999' },
    });
    const attachBtns = screen.getAllByRole('button', { name: 'Gắn ID' });
    fireEvent.click(attachBtns[1]);

    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));

    expect(
      await screen.findByText(
        "Tham chiếu tới phiên bản question '507f1f77bcf86cd799439999' không tồn tại hoặc sai loại học liệu.",
        { selector: 'p' },
      ),
    ).toBeVisible();
    // Edited title and entered ref remain intact!
    expect(screen.getByDisplayValue('Tiêu đề mới chưa mất')).toBeVisible();
  });

  it('handles draft update without altering publishedVersionId, VERSION_CONFLICT reload, publish, and hide confirmation', async () => {
    let serverItem = {
      id: '607f1f77bcf86cd799439777',
      kind: 'knowledge',
      status: 'published',
      latestRevision: 1,
      version: 2,
      publishedVersionId: '607f1f77bcf86cd799439888',
      draftPayload: {
        type: 'vocabulary',
        expression: '注文',
        reading: 'ちゅうもん',
        meaning: 'Gọi món',
        examples: [{ japanese: '注文します。', vietnamese: 'Tôi gọi món.' }],
      },
    };

    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === `/admin/content/${serverItem.id}`) return ok(serverItem);
      throw new Error(`Unexpected GET ${path}`);
    });

    // Simulate concurrent edit conflict first, then success after reload, then publish & hide
    const patchSpy = vi
      .spyOn(api, 'patch')
      .mockRejectedValueOnce(
        new ApiError({
          status: 409,
          code: 'VERSION_CONFLICT',
          message: 'Phiên bản học liệu đã bị thay đổi.',
          details: { currentVersion: 5 },
        }),
      )
      .mockImplementationOnce(async (_path, rawBody) => {
        const body =
          /** @type {{ expectedVersion: number, draftPayload: any }} */ (
            rawBody
          );
        expect(body.expectedVersion).toBe(5);
        serverItem = {
          ...serverItem,
          version: 6,
          draftPayload: body.draftPayload,
        };
        return ok(serverItem, 'patch-ok');
      });

    const postSpy = vi
      .spyOn(api, 'post')
      .mockImplementationOnce(async (path, body) => {
        expect(path).toBe(`/admin/content/${serverItem.id}/publish`);
        expect(body).toEqual({ expectedVersion: 6 });
        serverItem = {
          ...serverItem,
          status: 'published',
          latestRevision: 2,
          publishedVersionId: '607f1f77bcf86cd799439999',
          version: 7,
        };
        return ok(serverItem, 'pub-ok');
      })
      .mockImplementationOnce(async (path, body) => {
        expect(path).toBe(`/admin/content/${serverItem.id}/hide`);
        expect(body).toEqual({ expectedVersion: 7 });
        serverItem = {
          ...serverItem,
          status: 'hidden',
          version: 8,
        };
        return ok(serverItem, 'hide-ok');
      });

    openApp(`/admin/content/${serverItem.id}`);

    expect(
      await screen.findByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
    ).toHaveValue('Gọi món');

    // Edit draft & hit 409 conflict
    fireEvent.change(
      screen.getByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
      {
        target: { value: 'Đặt món (bản sửa)' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));

    expect(await screen.findByText('Xung đột phiên bản dữ liệu')).toBeVisible();
    // Stale draft preserved while conflict blocks writes
    expect(
      screen.getByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
    ).toHaveValue('Đặt món (bản sửa)');
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeDisabled();

    // Update server mock and reload latest state
    serverItem = {
      ...serverItem,
      version: 5,
      draftPayload: { ...serverItem.draftPayload, meaning: 'Gọi món v5' },
    };
    fireEvent.click(
      screen.getByRole('button', { name: 'Tải trạng thái mới nhất' }),
    );
    await waitFor(() => {
      expect(
        screen.getByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
      ).toHaveValue('Gọi món v5');
    });
    expect(getSpy).toHaveBeenCalledWith(
      `/admin/content/${serverItem.id}`,
      expect.any(Object),
    );

    // Save draft -> version becomes 6, publishedVersionId remains 607...888 (rev 1)
    fireEvent.click(
      screen.getByRole('button', { name: 'Áp dụng lại phần vừa sửa' }),
    );
    expect(screen.getByLabelText(/Giải nghĩa tiếng Việt/)).toHaveValue(
      'Đặt món (bản sửa)',
    );
    fireEvent.change(
      screen.getByLabelText(/Giải nghĩa tiếng Việt \(meaning\)/),
      {
        target: { value: 'Gọi món v6 nháp' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(/Đã lưu bản nháp ở v6/i)).toBeVisible();
    expect(patchSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('607f1f77bcf86cd799439888')).toBeVisible();

    // Publish new revision -> rev 2, v7
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản lại' }));
    const pubDialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(pubDialog).getByRole('button', { name: 'Xác nhận xuất bản' }),
    );
    expect(
      await screen.findByText(
        /Đã xuất bản học liệu thành công \(revision 2, v7\)/,
      ),
    ).toBeVisible();

    // Hide content -> confirms historical preservation & keeps publishedVersionId
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn học liệu' }));
    const hideDialog = await screen.findByRole('dialog');
    expect(
      within(hideDialog).getByText(
        /các phiên đang chạy, mục đã lưu và kết quả quiz trước đó vẫn giữ nguyên bản đã xuất bản/i,
      ),
    ).toBeVisible();
    fireEvent.click(
      within(hideDialog).getByRole('button', { name: 'Xác nhận ẩn' }),
    );

    expect(await screen.findByText(/Đã ẩn học liệu \(v8\)/)).toBeVisible();
    expect(postSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('607f1f77bcf86cd799439999')).toBeVisible();
  });

  it('reuses the same Idempotency-Key when retrying a failed publish after 503', async () => {
    const draftItem = {
      id: '607f1f77bcf86cd799439444',
      kind: 'knowledge',
      status: 'draft',
      latestRevision: 0,
      version: 0,
      publishedVersionId: null,
      draftPayload: {
        type: 'vocabulary',
        expression: '水',
        meaning: 'Nước',
        examples: [{ japanese: '水を飲む。', vietnamese: 'Uống nước.' }],
      },
    };

    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === `/admin/content/${draftItem.id}`) return ok(draftItem);
      throw new Error(`Unexpected GET ${path}`);
    });

    const postSpy = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Dịch vụ tạm thời bận.',
        }),
      )
      .mockResolvedValueOnce(
        ok({
          ...draftItem,
          status: 'published',
          latestRevision: 1,
          publishedVersionId: '607f1f77bcf86cd799439445',
          version: 1,
        }),
      );

    openApp(`/admin/content/${draftItem.id}`);
    expect(await screen.findByDisplayValue('水')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Xác nhận xuất bản' }),
    );

    const retryBtn = await screen.findByRole('button', {
      name: 'Thử gửi lại với cùng khóa thao tác',
    });
    fireEvent.click(retryBtn);

    expect(
      await screen.findByText(/Đã xuất bản học liệu thành công/),
    ).toBeVisible();
    expect(postSpy).toHaveBeenCalledTimes(2);
    const firstKey = postSpy.mock.calls[0][2]?.idempotencyKey;
    const secondKey = postSpy.mock.calls[1][2]?.idempotencyKey;
    expect(firstKey).toBeTruthy();
    expect(secondKey).toBe(firstKey);
  });

  it('supports error/empty list states and admin logout from SC-19 sidebar', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === '/admin/content?limit=20') {
        if (
          getSpy.mock.calls.filter(([p]) => String(p).startsWith('/admin'))
            .length === 1
        ) {
          throw new ApiError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Hệ thống đang bảo trì.',
          });
        }
        return ok({ items: [], nextCursor: null });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    const postSpy = vi.spyOn(api, 'post').mockResolvedValue(ok(null));

    openApp('/admin/content');

    expect(await screen.findByText('Hệ thống đang bảo trì.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(
      await screen.findByText('Chưa có học liệu nào trong hệ thống.'),
    ).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/auth/logout', {});
    });
    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập' }),
    ).toBeVisible();
  });

  it('preserves unsaved draft edits when hiding a published item', async () => {
    const publishedItem = {
      id: '607f1f77bcf86cd799439801',
      kind: 'knowledge',
      status: 'published',
      latestRevision: 1,
      publishedVersionId: '607f1f77bcf86cd799439802',
      version: 2,
      draftPayload: {
        type: 'vocabulary',
        expression: '注文',
        reading: 'ちゅうもん',
        meaning: 'Gọi món',
        examples: [{ japanese: '注文します。', vietnamese: 'Tôi gọi món.' }],
      },
    };

    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === `/admin/content/${publishedItem.id}`) {
        return ok(publishedItem);
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    vi.spyOn(api, 'post').mockImplementationOnce(async () =>
      ok({
        ...publishedItem,
        status: 'hidden',
        version: 3,
      }),
    );

    openApp(`/admin/content/${publishedItem.id}`);
    const meaningField = await screen.findByLabelText(/Giải nghĩa tiếng Việt/);
    fireEvent.change(meaningField, {
      target: { value: 'Bản nháp đang sửa chưa lưu' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn học liệu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/giữ nguyên các chỉnh sửa này/);
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Xác nhận ẩn' }),
    );

    expect(
      await screen.findByText(
        /Các chỉnh sửa nháp chưa lưu trên màn hình vẫn được giữ nguyên/,
      ),
    ).toBeVisible();
    expect(screen.getByLabelText(/Giải nghĩa tiếng Việt/)).toHaveValue(
      'Bản nháp đang sửa chưa lưu',
    );
    expect(screen.getByRole('button', { name: 'Xuất bản lại' })).toBeDisabled();
  });

  it('surfaces loadError with retry when reloading after VERSION_CONFLICT fails without losing local edits', async () => {
    const serverItem = {
      id: '607f1f77bcf86cd799439811',
      kind: 'knowledge',
      status: 'draft',
      latestRevision: 0,
      publishedVersionId: null,
      version: 2,
      draftPayload: {
        type: 'vocabulary',
        expression: 'お茶',
        reading: 'おちゃ',
        meaning: 'Trà ban đầu',
        examples: [
          { japanese: 'お茶を飲みます。', vietnamese: 'Tôi uống trà.' },
        ],
      },
    };

    let detailAttempts = 0;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === `/admin/content/${serverItem.id}`) {
        detailAttempts += 1;
        if (detailAttempts === 1) return ok(serverItem);
        if (detailAttempts === 2) {
          throw new ApiError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Không thể kết nối máy chủ khi tải lại.',
          });
        }
        return ok({
          ...serverItem,
          version: 3,
          draftPayload: {
            ...serverItem.draftPayload,
            meaning: 'Trà bản mới từ tab khác',
          },
        });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    vi.spyOn(api, 'patch').mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Phiên bản học liệu đã thay đổi.',
        details: { currentVersion: 3 },
      }),
    );

    openApp(`/admin/content/${serverItem.id}`);
    const meaningField = await screen.findByLabelText(/Giải nghĩa tiếng Việt/);
    fireEvent.change(meaningField, {
      target: { value: 'Bản nháp của tôi' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));

    expect(await screen.findByText('Xung đột phiên bản dữ liệu')).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Tải trạng thái mới nhất' }),
    );

    expect(
      await screen.findByText('Không thể kết nối máy chủ khi tải lại.'),
    ).toBeVisible();
    expect(screen.getByLabelText(/Giải nghĩa tiếng Việt/)).toHaveValue(
      'Bản nháp của tôi',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thử tải lại' }));
    expect(
      await screen.findByDisplayValue('Trà bản mới từ tab khác'),
    ).toBeVisible();
  });

  it('keeps pagination usable when quick search has no match on already-loaded pages', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (path === '/admin/content?limit=20') {
        return ok({
          items: [
            {
              id: '607f1f77bcf86cd799439821',
              kind: 'deck',
              status: 'published',
              level: 'N5',
              title: 'Ở quán cà phê',
              latestRevision: 1,
              publishedVersionId: '607f1f77bcf86cd799439822',
              version: 1,
            },
          ],
          nextCursor: 'cursor-page-2',
        });
      }
      if (path === '/admin/content?limit=20&cursor=cursor-page-2') {
        return ok({
          items: [
            {
              id: '607f1f77bcf86cd799439823',
              kind: 'deck',
              status: 'published',
              level: 'N4',
              title: 'Phở Hà Nội',
              latestRevision: 1,
              publishedVersionId: '607f1f77bcf86cd799439824',
              version: 1,
            },
          ],
          nextCursor: null,
        });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    openApp('/admin/content');
    expect(await screen.findByText('Ở quán cà phê')).toBeVisible();

    fireEvent.change(screen.getByLabelText('Lọc trong trang này'), {
      target: { value: 'Phở' },
    });

    expect(
      screen.getByText(/Chưa có học liệu khớp từ khóa trong trang này/),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Tạo học liệu đầu tiên' }),
    ).toBeNull();
    const loadMoreBtn = screen.getByRole('button', { name: 'Sau' });
    expect(loadMoreBtn).toBeVisible();
    fireEvent.click(loadMoreBtn);

    expect(await screen.findByText('Phở Hà Nội')).toBeVisible();
  });

  it('redirects to /login on 401 from reference picker', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (String(path).startsWith('/admin/content')) {
        throw new ApiError({
          status: 401,
          code: 'AUTH_REQUIRED',
          message: 'Phiên đăng nhập đã hết hạn.',
        });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    openApp('/admin/content/new');

    expect(
      await screen.findByRole('heading', { name: 'Đăng nhập' }),
    ).toBeVisible();
  });

  it('clears stale indexed errors on array removal and preserves correctOptionId when editing duplicate option IDs', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/auth/me') return ok(ADMIN_ME);
      if (String(path).startsWith('/admin/content')) {
        return ok({ items: [], nextCursor: null });
      }
      throw new Error(`Unexpected GET ${path}`);
    });

    openApp('/admin/content/new');
    await screen.findByRole('heading', { name: 'Tạo nháp học liệu mới' });
    fireEvent.click(screen.getByRole('button', { name: /Câu hỏi quiz/ }));

    const id2Input = screen.getByLabelText(/Mã lựa chọn \(id #2\)/);
    fireEvent.change(id2Input, { target: { value: 'a' } });
    fireEvent.change(id2Input, { target: { value: 'c' } });

    const radios = screen.getAllByRole('radio');
    expect(radios[0]).toBeChecked();
    expect(radios[1]).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: '+ Thêm lựa chọn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Nội dung lựa chọn #2/)).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xóa lựa chọn 1' }));
    expect(screen.getByLabelText(/Nội dung lựa chọn #2/)).not.toHaveAttribute(
      'aria-invalid',
    );
  });
});
