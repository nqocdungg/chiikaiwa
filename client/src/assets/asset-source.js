import { getAsset } from '../../../shared/asset-library/registry.js';

const bundledAssets = import.meta.glob(
  [
    './{auth,library/island,mascots,ui}/*.{webp,png,svg,gif}',
    './library/island/scenes/**/*.{webp,png}',
    '!./library/island/building-*',
    '!./library/island/fishing-mascot.webp',
    '!./library/island/icon-cafe.webp',
  ],
  {
    eager: true,
    query: '?url',
    import: 'default',
  },
);

/** @param {unknown} assetId */
export function resolveAssetSource(assetId) {
  const asset = getAsset(assetId);
  if (!asset || asset.type === 'island-template') return undefined;
  if (asset.path.startsWith('/')) return asset.path;
  const src = bundledAssets['./' + asset.path];
  return typeof src === 'string' ? src : undefined;
}
