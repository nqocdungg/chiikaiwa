import { useSyncExternalStore } from 'react';

const motionQuery = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion() {
  return window.matchMedia?.(motionQuery).matches ?? false;
}

/** @param {() => void} onChange */
function observeMotion(onChange) {
  const media = window.matchMedia?.(motionQuery);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}

export function useIslandMotion() {
  const reduced = useSyncExternalStore(
    observeMotion,
    prefersReducedMotion,
    () => true,
  );
  return !reduced && typeof Element.prototype.animate === 'function';
}
