import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BrowserRouter } from 'react-router';
import {
  clearQuizLeaveMarker,
  hasActiveQuizMarker,
  hasPendingQuizMarkerClear,
  useQuizLeaveGuard,
} from '../../client/src/features/quiz/use-quiz-leave-guard.js';
import {
  splitByLang,
  textLang,
} from '../../client/src/features/quiz/quiz-text.js';

/**
 * @param {{ active: boolean, onBlocked: () => void }} props
 */
function GuardHarness({ active, onBlocked }) {
  useQuizLeaveGuard({ active, onBlocked });
  return null;
}

/**
 * @param {string} route
 * @param {{ active?: boolean, onBlocked?: () => void }} [options]
 */
function mountGuard(route, { active = true, onBlocked = vi.fn() } = {}) {
  globalThis.history.replaceState(null, '', route);
  return {
    onBlocked,
    ...render(
      createElement(
        BrowserRouter,
        null,
        createElement(GuardHarness, { active, onBlocked }),
      ),
    ),
  };
}

describe('useQuizLeaveGuard marker lifecycle & quiz-text helpers', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.history.replaceState(null, '', '/');
  });

  it('waits past 100ms for delayed popstate and settles only once the marker token is popped', async () => {
    mountGuard('/quiz/q-m1');
    expect(hasActiveQuizMarker('/quiz/q-m1')).toBe(true);
    const markedState = globalThis.history.state;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const backSpy = vi
      .spyOn(globalThis.history, 'back')
      .mockImplementation(() => {});

    let settled = false;
    const clearing = clearQuizLeaveMarker('/quiz/q-m1').then(() => {
      settled = true;
    });

    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(hasPendingQuizMarkerClear()).toBe(true);

    // Beyond the previous 100ms bug threshold: must stay pending until popstate removes marker
    await vi.advanceTimersByTimeAsync(250);
    expect(settled).toBe(false);

    // An unrelated popstate where the marker token is still on history.state must NOT settle early
    globalThis.history.replaceState(markedState, '', '/quiz/q-m1');
    globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate'));
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    // Simulated back completes: underlying entry restored without this marker token
    globalThis.history.replaceState(null, '', '/quiz/q-m1');
    globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate'));
    await clearing;

    expect(settled).toBe(true);
    expect(hasActiveQuizMarker('/quiz/q-m1')).toBe(false);
    expect(hasPendingQuizMarkerClear()).toBe(false);
  });

  it('falls back to resolving after CLEAR_TIMEOUT_MS (3000ms) if popstate never fires', async () => {
    mountGuard('/quiz/q-timeout');
    expect(hasActiveQuizMarker('/quiz/q-timeout')).toBe(true);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(globalThis.history, 'back').mockImplementation(() => {});

    let settled = false;
    const clearing = clearQuizLeaveMarker('/quiz/q-timeout').then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(2999);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await clearing;
    expect(settled).toBe(true);
    expect(hasPendingQuizMarkerClear()).toBe(false);
  });

  it('coalesces concurrent clearQuizLeaveMarker calls into a single history.back()', async () => {
    mountGuard('/quiz/q-coalesce');
    const backSpy = vi
      .spyOn(globalThis.history, 'back')
      .mockImplementation(() => {});

    const p1 = clearQuizLeaveMarker('/quiz/q-coalesce');
    const p2 = clearQuizLeaveMarker('/quiz/q-coalesce');
    expect(p1).toBe(p2);
    expect(backSpy).toHaveBeenCalledTimes(1);

    globalThis.history.replaceState(null, '', '/quiz/q-coalesce');
    globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate'));
    await p1;
    expect(hasPendingQuizMarkerClear()).toBe(false);
  });

  it('does not push marker or block when popstate lands off the quiz route (S1)', () => {
    const { onBlocked } = mountGuard('/quiz/q-route');
    expect(hasActiveQuizMarker('/quiz/q-route')).toBe(true);

    // Simulate multi-step browser Back jumping straight to another route
    globalThis.history.replaceState(null, '', '/topics/topic-1');
    globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate'));

    expect(onBlocked).not.toHaveBeenCalled();
    expect(hasActiveQuizMarker('/quiz/q-route')).toBe(false);
    expect(globalThis.history.state).toBeNull();
  });

  it('detects Japanese script reliably for lang="ja" annotations (S7)', () => {
    expect(textLang('犬')).toBe('ja');
    expect(textLang('あいう')).toBe('ja');
    expect(textLang('ホットコーヒー')).toBe('ja');
    expect(textLang('Lサイズ mang nghĩa kích thước lớn.')).toBeUndefined();
    expect(
      textLang("Từ ghép hoàn chỉnh là '不手際' (ふてぎわ)."),
    ).toBeUndefined();
    expect(textLang('Chọn đáp án đúng')).toBeUndefined();
    expect(textLang('')).toBeUndefined();
    expect(textLang(undefined)).toBeUndefined();
  });

  it('splits mixed Vietnamese and Japanese text into language runs (S7)', () => {
    expect(splitByLang("Từ ghép hoàn chỉnh là '不手際' (ふてぎわ).")).toEqual([
      { text: "Từ ghép hoàn chỉnh là '" },
      { text: '不手際', lang: 'ja' },
      { text: "' (" },
      { text: 'ふてぎわ', lang: 'ja' },
      { text: ').' },
    ]);
    expect(
      splitByLang("'〜に至っては' đưa ra một trường hợp nổi bật."),
    ).toEqual([
      { text: "'" },
      { text: '〜に至っては', lang: 'ja' },
      { text: "' đưa ra một trường hợp nổi bật." },
    ]);
    expect(splitByLang('10〜20')).toEqual([{ text: '10〜20' }]);
    expect(splitByLang('ホットコーヒーをお願いします。')).toEqual([
      { text: 'ホットコーヒーをお願いします。', lang: 'ja' },
    ]);
    expect(splitByLang('')).toEqual([]);
  });
});
