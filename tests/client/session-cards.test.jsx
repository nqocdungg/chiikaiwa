import '@testing-library/jest-dom/vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../client/src/services/api-client.js';
import { getIdentityEpoch } from '../../client/src/services/cache.js';
import { useSessionCards } from '../../client/src/features/kaiwa/use-session-cards.js';
vi.mock('../../client/src/services/api-client.js', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  createIdempotencyKey: () => crypto.randomUUID(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('loads all deck pages and keeps the committed session until the server responds', async () => {
  vi.mocked(api.get)
    .mockResolvedValueOnce({
      data: { items: [{ versionId: 'v1' }], nextCursor: 'next' },
      meta: {},
      epoch: getIdentityEpoch(),
    })
    .mockResolvedValueOnce({
      data: { items: [{ versionId: 'v2' }] },
      meta: {},
      epoch: getIdentityEpoch(),
    });
  /** @type {import('../../client/src/features/kaiwa/session-api.js').Session} */
  const session = {
    id: 'room',
    status: 'active',
    version: 4,
    members: [],
    activeDurationMs: 0,
    selectionRemainingMs: 60000,
  };
  const refresh = vi.fn();
  const { result } = renderHook(() => useSessionCards(session, refresh));
  await waitFor(() => expect(result.current.decks).toHaveLength(2));
  vi.mocked(api.post).mockResolvedValue({
    data: { ...session, version: 5 },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  await act(() =>
    result.current.command('deck-selection', { deckVersionId: 'v2' }),
  );
  expect(api.post).toHaveBeenCalledWith(
    '/sessions/room/deck-selection',
    { expectedVersion: 4, deckVersionId: 'v2' },
    expect.objectContaining({ idempotencyKey: expect.any(String) }),
  );
  expect(refresh).toHaveBeenCalledOnce();
});

it('reuses the same operation key after a lost response and blocks double submission', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: { items: [] },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  /** @type {import('../../client/src/features/kaiwa/session-api.js').Session} */
  const session = {
    id: 'room',
    status: 'active',
    version: 4,
    deckVersionId: 'deck',
    members: [],
    activeDurationMs: 0,
    selectionRemainingMs: 0,
  };
  const refresh = vi.fn();
  const { result } = renderHook(() => useSessionCards(session, refresh));
  vi.mocked(api.post)
    .mockRejectedValueOnce(new Error('Mất phản hồi'))
    .mockResolvedValueOnce({
      data: { ...session, version: 5 },
      meta: {},
      epoch: getIdentityEpoch(),
    });
  await act(async () => {
    const first = result.current.command('draws', { slot: 7 });
    await result.current.command('draws', { slot: 7 });
    await first;
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(() => result.current.command('draws', { slot: 7 }));
  expect(vi.mocked(api.post).mock.calls[0][2]?.idempotencyKey).toBe(
    vi.mocked(api.post).mock.calls[1][2]?.idempotencyKey,
  );
  expect(refresh).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: 5 }),
  );
});

it('refreshes on a version conflict without automatically replaying the intent', async () => {
  /** @type {import('../../client/src/features/kaiwa/session-api.js').Session} */
  const session = {
    id: 'room',
    status: 'active',
    version: 4,
    deckVersionId: 'deck',
    members: [],
    activeDurationMs: 0,
    selectionRemainingMs: 0,
  };
  const refresh = vi.fn();
  const { result } = renderHook(() => useSessionCards(session, refresh));
  vi.mocked(api.post).mockRejectedValue(
    Object.assign(new Error('Version conflict'), { status: 409 }),
  );
  await act(() => result.current.command('control/claim'));
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith();
  expect(result.current.error).toBe('Version conflict');
});
import { fireEvent, render, screen } from '@testing-library/react';
import { LiveSessionCards } from '../../client/src/features/kaiwa/components/LiveSessionCards.jsx';

function liveSession(extra = {}) {
  return /** @type {ReturnType<typeof import('../../client/src/features/kaiwa/use-session-room.js').useSessionRoom>} */ (
    /** @type {unknown} */ ({
      session: {
        id: 'room',
        status: 'active',
        version: 4,
        controllerKey: 'user:a',
        members: [
          { actorKey: 'user:a', displayName: 'An' },
          { actorKey: 'user:b', displayName: 'Bình' },
        ],
        activeDurationMs: 0,
        selectionRemainingMs: 60000,
        ...extra,
      },
      refresh: vi.fn(),
    })
  );
}

it('shows every published deck and sends the selected revision', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: {
      items: [
        { versionId: 'v1', title: 'Cà phê', level: 'N5', scenarioCount: 3 },
        { versionId: 'v2', title: 'Đại học', level: 'N4', scenarioCount: 6 },
      ],
    },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  vi.mocked(api.post).mockResolvedValue({
    data: { id: 'room', version: 5 },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  render(
    <LiveSessionCards live={liveSession()} identity="user:a" paused={false} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Đại học/ }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/sessions/room/deck-selection',
      { expectedVersion: 4, deckVersionId: 'v2' },
      expect.anything(),
    ),
  );
});

it('renders actual face-down slot numbers and disables drawing for the other member', () => {
  render(
    <LiveSessionCards
      live={liveSession({
        deckVersionId: 'deck',
        slots: [
          { slot: 2, status: 'completed' },
          { slot: 7, status: 'faceDown' },
        ],
      })}
      identity="user:b"
      paused={false}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Bốc lá 3' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Bốc lá 8' })).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Lấy quyền điều khiển' }),
  ).toBeEnabled();
});

it('shows only the supplied private role and lets only the partner respond to consent', async () => {
  const live = liveSession({
    deckVersionId: 'deck',
    currentCard: {
      id: 'card',
      title: 'カフェ',
      context: '店',
      objective: '注文',
      myRole: '店員です',
      myRoleVietnamese: 'Bạn là nhân viên',
    },
    pendingAction: {
      id: 'action',
      kind: 'swapRoles',
      cardId: 'card',
      proposedBy: 'user:b',
    },
  });
  vi.mocked(api.post).mockResolvedValue({
    data: { ...live.session, version: 5 },
    meta: {},
    epoch: getIdentityEpoch(),
  });
  const { rerender } = render(
    <LiveSessionCards live={live} identity="user:a" paused={false} />,
  );
  expect(screen.getByText('店員です')).toBeInTheDocument();
  expect(screen.queryByText('Bạn là nhân viên')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đồng ý' }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      '/sessions/room/actions/action/responses',
      { expectedVersion: 4, decision: 'accept' },
      expect.anything(),
    ),
  );
  rerender(<LiveSessionCards live={live} identity="user:b" paused={false} />);
  expect(screen.queryByRole('button', { name: 'Đồng ý' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hủy' })).toBeNull();
});
