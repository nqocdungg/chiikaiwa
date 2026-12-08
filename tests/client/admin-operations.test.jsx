import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import {
  AdminOperations,
  AdminStatistics,
} from '../../client/src/features/admin/AdminOperations.jsx';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';
import { ApiError } from '../../client/src/services/errors.js';

vi.mock('../../client/src/features/auth/use-auth.js', () => ({
  useAuth: () => ({}),
}));
/** @param {unknown} data */
function ok(data) {
  return { data, epoch: getIdentityEpoch(), meta: {}, idempotencyKey: null };
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('confirms lock and unlock and reloads a stale account before another write', async () => {
  const user = {
    id: 'u1',
    email: 'learner@example.org',
    displayName: 'Học viên',
    version: 1,
    status: 'active',
  };
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce(ok({ items: [user], nextCursor: null }))
    .mockResolvedValue(
      ok({
        items: [{ ...user, version: 2, status: 'locked' }],
        nextCursor: null,
      }),
    );
  const patch = vi
    .spyOn(api, 'patch')
    .mockRejectedValueOnce(
      new ApiError({
        code: 'VERSION_CONFLICT',
        status: 409,
        message: 'Đã thay đổi',
      }),
    )
    .mockResolvedValue(ok({ id: user.id, version: 3, status: 'active' }));
  render(<AdminOperations users />);
  fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
  expect(screen.getByText('u1')).toBeVisible();
  fireEvent.click(screen.getByText('Khóa'));
  fireEvent.click(screen.getByText('Hủy'));
  expect(patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Xem chi tiết'));
  fireEvent.click(screen.getByText('Khóa'));
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Khóa'));
  await screen.findByText(/Dữ liệu đã thay đổi/);
  expect(patch).toHaveBeenCalledWith(
    '/admin/users/u1/status',
    { status: 'locked', expectedVersion: 1 },
    { idempotencyKey: expect.any(String) },
  );
  fireEvent.click(await screen.findByText('Xem chi tiết'));
  fireEvent.click(screen.getByText('Mở khóa'));
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Mở khóa'));
  await screen.findByText('Đã cập nhật tài khoản.');
  expect(patch).toHaveBeenLastCalledWith(
    '/admin/users/u1/status',
    { status: 'active', expectedVersion: 2 },
    { idempotencyKey: expect.any(String) },
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Xem chi tiết' })).toHaveFocus(),
  );
  expect(get).toHaveBeenCalledTimes(3);
});

it('hydrates report detail and retries the same edit with the same key', async () => {
  const record = {
    id: 'r1',
    reason: 'Đề nghị xem xét',
    status: 'new',
    version: 1,
  };
  vi.spyOn(api, 'get').mockImplementation(async (path) =>
    ok(
      path === '/admin/reports/r1'
        ? {
            ...record,
            status: 'inProgress',
            version: 5,
            resolution: 'Đang xác minh',
          }
        : { items: [record], nextCursor: null },
    ),
  );
  const patch = vi
    .spyOn(api, 'patch')
    .mockRejectedValueOnce(
      new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Mất kết nối',
      }),
    )
    .mockResolvedValue(ok({ ...record, version: 6 }));
  render(<AdminOperations users={false} />);
  fireEvent.click(await screen.findByText('Xem báo cáo'));
  await waitFor(() =>
    expect(screen.getByDisplayValue('Đang xác minh')).toBeVisible(),
  );
  fireEvent.change(screen.getByLabelText('Trạng thái báo cáo'), {
    target: { value: 'resolved' },
  });
  fireEvent.click(screen.getByText('Lưu kết quả'));
  await screen.findByText('Mất kết nối');
  fireEvent.click(screen.getByText('Lưu kết quả'));
  await screen.findByText('Đã cập nhật báo cáo.');
  expect(patch.mock.calls[0]).toEqual([
    '/admin/reports/r1',
    { status: 'resolved', expectedVersion: 5, resolution: 'Đang xác minh' },
    { idempotencyKey: expect.any(String) },
  ]);
  expect(patch.mock.calls[1]).toEqual(patch.mock.calls[0]);
});

it('returns focus to the status filter when the updated report leaves the list', async () => {
  const record = { id: 'r2', reason: 'Kiểm tra', status: 'new', version: 1 };
  let updated = false;
  vi.spyOn(api, 'get').mockImplementation(async (path) =>
    ok(
      path === '/admin/reports/r2'
        ? record
        : { items: updated ? [] : [record], nextCursor: null },
    ),
  );
  vi.spyOn(api, 'patch').mockImplementation(async () => {
    updated = true;
    return ok({ ...record, status: 'resolved', version: 2 });
  });
  render(<AdminOperations users={false} />);
  const filter = screen.getByLabelText('Lọc theo trạng thái');
  fireEvent.change(filter, { target: { value: 'new' } });
  fireEvent.click(await screen.findByText('Xem báo cáo'));
  fireEvent.change(await screen.findByLabelText('Trạng thái báo cáo'), {
    target: { value: 'resolved' },
  });
  fireEvent.click(screen.getByText('Lưu kết quả'));
  await screen.findByText('Không có kết quả.');
  expect(filter).toHaveFocus();
});

it('shows no counters during service or payload errors and accepts real zeroes', async () => {
  vi.spyOn(api, 'get')
    .mockRejectedValueOnce(new Error('Thống kê chưa sẵn sàng'))
    .mockResolvedValueOnce(ok({ registeredAccounts: 12 }))
    .mockResolvedValueOnce(
      ok({
        registeredAccounts: 12,
        startedSessions: 0,
        reviewCount: 34,
        submittedQuizCount: 56,
      }),
    );
  render(<AdminStatistics />);
  await screen.findByRole('alert');
  expect(screen.queryByText('0')).toBeNull();
  fireEvent.click(screen.getByText('Thử lại'));
  await screen.findByText(/Dữ liệu thống kê không hợp lệ/);
  expect(screen.queryByText('12')).toBeNull();
  fireEvent.click(screen.getByText('Thử lại'));
  expect(await screen.findByText('0')).toBeVisible();
  for (const value of ['12', '34', '56'])
    expect(screen.getByText(value)).toBeVisible();
});
