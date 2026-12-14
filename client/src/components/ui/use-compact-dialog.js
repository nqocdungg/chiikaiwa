import { useEffect, useState } from 'react';

/** @param {string} query */
export function useCompactDialog(query) {
  const [media] = useState(() => window.matchMedia?.(query));
  const [compact, setCompact] = useState(media?.matches ?? false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function update() {
      setCompact(media?.matches ?? false);
      setOpen(false);
    }
    media?.addEventListener('change', update);
    return () => media?.removeEventListener('change', update);
  }, [media]);

  return { compact, open, setOpen };
}
