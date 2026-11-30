import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

const MARKER = 'ckQuizLeaveGuard';
const CLEAR_TIMEOUT_MS = 3000;

let markerSeq = 0;
let activePopToken = /** @type {number | null} */ (null);
let activePopPromise = /** @type {Promise<void> | null} */ (null);

/** @param {string} routeKey */
function isOnQuizRoute(routeKey) {
  return window.location.pathname === routeKey;
}

/** @returns {{ token: number, routeKey: string, href: string } | null} */
function getMarkerInfo() {
  const raw = window.history.state?.[MARKER];
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.token !== 'number' || typeof raw.routeKey !== 'string') {
    return null;
  }
  return /** @type {{ token: number, routeKey: string, href: string }} */ (raw);
}

/**
 * Checks whether the current top history entry is a quiz leave-guard marker
 * belonging to the given routeKey and URL.
 *
 * @param {string} routeKey
 */
export function hasActiveQuizMarker(routeKey) {
  const info = getMarkerInfo();
  if (!info) return false;
  return info.routeKey === routeKey && info.href === window.location.href;
}

/** @returns {boolean} */
export function hasPendingQuizMarkerClear() {
  return activePopPromise !== null;
}

/**
 * Pops the top quiz leave-guard marker entry (if present for the current route)
 * so leaving or transitioning to submitted results does not leave a duplicate
 * `/quiz/:id` entry in browser history.
 *
 * @param {string} routeKey
 * @returns {Promise<void>}
 */
export function clearQuizLeaveMarker(routeKey) {
  if (!hasActiveQuizMarker(routeKey)) {
    return activePopPromise ?? Promise.resolve();
  }
  const info = getMarkerInfo();
  if (!info) return Promise.resolve();

  if (activePopToken === info.token && activePopPromise) {
    return activePopPromise;
  }

  activePopToken = info.token;
  activePopPromise = new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener('popstate', onPop);
      window.clearTimeout(timer);
      if (activePopToken === info.token) {
        activePopToken = null;
        activePopPromise = null;
      }
      resolve();
    };

    const finishWhenMarkerGone = () => {
      if (getMarkerInfo()?.token === info.token) {
        return;
      }
      finish();
    };

    const onPop = () => {
      queueMicrotask(finishWhenMarkerGone);
    };

    const timer = window.setTimeout(finish, CLEAR_TIMEOUT_MS);
    window.addEventListener('popstate', onPop);
    window.history.back();
  });

  return activePopPromise;
}

/**
 * @param {{ active: boolean, onBlocked: () => void }} props
 */
export function useQuizLeaveGuard({ active, onBlocked }) {
  const location = useLocation();
  const routeKey = location.pathname;
  const blockedRef = useRef(onBlocked);
  const releasedRef = useRef(false);

  useEffect(() => {
    blockedRef.current = onBlocked;
  }, [onBlocked]);

  useEffect(() => {
    releasedRef.current = false;
    if (!active) return undefined;

    /** @param {BeforeUnloadEvent} event */
    const warnBeforeUnload = (event) => {
      if (releasedRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };

    const pushMarker = () => {
      if (hasActiveQuizMarker(routeKey)) return;
      const token = ++markerSeq;
      window.history.pushState(
        {
          ...(window.history.state ?? {}),
          [MARKER]: { token, routeKey, href: window.location.href },
        },
        '',
      );
    };

    const interceptBack = () => {
      if (
        releasedRef.current ||
        activePopToken !== null ||
        !isOnQuizRoute(routeKey) ||
        hasActiveQuizMarker(routeKey)
      ) {
        return;
      }
      pushMarker();
      blockedRef.current();
    };

    window.addEventListener('beforeunload', warnBeforeUnload);
    pushMarker();
    window.addEventListener('popstate', interceptBack);

    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload);
      window.removeEventListener('popstate', interceptBack);
    };
  }, [active, routeKey]);

  return useCallback(() => {
    releasedRef.current = true;
  }, []);
}
