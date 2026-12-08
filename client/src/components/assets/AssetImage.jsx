import { getAsset } from '../../../../shared/asset-library/registry.js';
import { resolveAssetSource } from '../../assets/asset-source.js';

/** @param {{assetId?: string, fallbackId?: string} & Omit<import('react').ComponentPropsWithoutRef<'img'>, 'src'>} props */
export function AssetImage({ assetId, fallbackId, alt = '', ...props }) {
  for (const id of [assetId, fallbackId]) {
    const asset = getAsset(id);
    const src = resolveAssetSource(id);
    if (asset && src) {
      return (
        <img
          width={asset.width}
          height={asset.height}
          {...props}
          alt={alt}
          src={src}
          data-asset-id={asset.id}
        />
      );
    }
  }
  return null;
}
