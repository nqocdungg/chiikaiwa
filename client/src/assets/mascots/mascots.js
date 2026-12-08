import { resolveAssetSource } from '../asset-source.js';

/** @param {string} motionId @param {string} stillId */
function mascot(motionId, stillId) {
  const src = resolveAssetSource(motionId);
  const stillSrc = resolveAssetSource(stillId);
  if (!src || !stillSrc) throw new Error('Missing registered mascot artwork');
  return { src, stillSrc };
}

export const usagi = mascot('mascot_usagi_bounce', 'mascot_usagi_still');
export const hachiware = mascot(
  'mascot_hachiware_wave',
  'mascot_hachiware_still',
);
export const chiikawa = mascot(
  'mascot_chiikawa_wave',
  'mascot_chiikawa_visitor',
);
