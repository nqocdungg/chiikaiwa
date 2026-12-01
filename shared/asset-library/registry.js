import approvedLandmarks from './landmarks-pastel-v1.json' with { type: 'json' };
import approvedMetadata from './landmark-metadata.json' with { type: 'json' };
import legacyAssignments from './legacy-topic-landmarks.json' with { type: 'json' };
import catalog from './catalog.json' with { type: 'json' };
import sceneLibrary from './scenes-pastel-v1.json' with { type: 'json' };
import islandTemplates from './island-templates.json' with { type: 'json' };

/** @typedef {'landmark'|'mascot'|'environment'|'prop'|'sticker'|'scene'|'island-template'} AssetType */
/** @typedef {{id: string, type: AssetType, category: string, label: string, path: string, tags: string[], status: 'active'|'deprecated', styleVersion: string, width?: number, height?: number, anchor?: {x: number, y: number}, companionId?: string, landmarkId?: string}} Asset */
/** @typedef {{id?: string, contentId?: string, topicKey?: string, title?: string, description?: string, landmarkAssetId?: string}} TopicAssetInput */

const metadata =
  /** @type {Record<string, { label: string, tags: string[], companionId?: string}>} */ (
    approvedMetadata
  );
const legacy = /** @type {Record<string, string>} */ (legacyAssignments);
const fallbackLandmarkId = 'landmark_cottage_001';
const sceneForLandmark = new Map(
  sceneLibrary.map((scene) => [scene.landmarkId, scene.id]),
);

/** @type {Array<Omit<Asset, 'path' | 'label' | 'tags' | 'type' | 'status'> & {file: string, type: string, label?: string, tags?: string[], status?: Asset['status']}>} */
const landmarkEntries = approvedLandmarks;

/** @type {ReadonlyArray<Asset>} */
export const assets = [
  ...landmarkEntries.map((entry) => ({
    ...entry,
    type: /** @type {const} */ ('landmark'),
    label: entry.label ?? metadata[entry.category]?.label ?? entry.category,
    tags: entry.tags ?? metadata[entry.category]?.tags ?? [],
    companionId: entry.companionId,
    path: '/assets/chiikaiwa/pastel-v1/' + entry.file,
    status: entry.status ?? 'active',
  })),
  .../** @type {Asset[]} */ (catalog),
  .../** @type {Asset[]} */ (sceneLibrary),
  ...islandTemplates.map(
    ({ id, label, category, tags, status, styleVersion }) => ({
      id,
      label,
      category,
      tags,
      styleVersion,
      status: /** @type {Asset['status']} */ (status),
      type: /** @type {const} */ ('island-template'),
      path: 'shared/asset-library/island-templates.json',
    }),
  ),
].map((asset) =>
  asset.type === 'landmark'
    ? {
        ...asset,
        companionId:
          asset.companionId ??
          sceneForLandmark.get(asset.id) ??
          metadata[asset.category]?.companionId,
      }
    : asset,
);

const byId = new Map(assets.map((asset) => [asset.id, asset]));
if (byId.size !== assets.length) throw new Error('Asset IDs must be unique');

/** @param {unknown} id */
export function getAsset(id) {
  return typeof id === 'string' ? byId.get(id) : undefined;
}

/** @param {string} id */
export function getIslandTemplate(id) {
  return islandTemplates.find((template) => template.id === id);
}

/** @param {string} text */
function normalize(text) {
  return text
    .normalize('NFD')
    .toLocaleLowerCase('vi')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gu, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** @param {{type?: AssetType, category?: string, query?: string, includeDeprecated?: boolean}} [options] */
export function searchAssets({
  type,
  category,
  query = '',
  includeDeprecated = false,
} = {}) {
  const terms = normalize(query).split(' ').filter(Boolean);
  return assets.filter((asset) => {
    if (
      (!includeDeprecated && asset.status !== 'active') ||
      (type && asset.type !== type) ||
      (category && asset.category !== category)
    )
      return false;

    const text = normalize(
      [asset.id, asset.label, asset.category, ...asset.tags].join(' '),
    );
    return terms.every((term) => text.includes(term));
  });
}

const suggestions = searchAssets({ type: 'landmark' }).map((asset) => ({
  asset,
  category: normalize(asset.category),
  tags: asset.tags.map(normalize).filter(Boolean),
}));

const configuredFallback = getAsset(fallbackLandmarkId);
if (
  configuredFallback?.type !== 'landmark' ||
  configuredFallback.status !== 'active'
) {
  throw new Error('The default topic landmark must be active');
}
const fallback = configuredFallback;

/** @param {TopicAssetInput} topic @returns {Asset} */
export function resolveTopicLandmark(topic) {
  const manual = getAsset(topic.landmarkAssetId);
  if (manual?.type === 'landmark') return manual;

  const assigned = getAsset(legacy[topic.contentId ?? topic.id ?? '']);
  if (assigned?.type === 'landmark' && assigned.status === 'active')
    return assigned;

  const key = normalize(topic.topicKey ?? '');
  const title = ' ' + normalize(topic.title ?? '') + ' ';
  const description = ' ' + normalize(topic.description ?? '') + ' ';
  let best = fallback;
  let bestScore = 0;
  for (const { asset, category, tags } of suggestions) {
    const score =
      (key && (key === category || tags.includes(key)) ? 10 : 0) +
      tags.reduce((sum, tag) => {
        const phrase = ' ' + tag + ' ';
        return (
          sum +
          (title.includes(phrase) ? 5 : description.includes(phrase) ? 1 : 0)
        );
      }, 0);
    if (score > bestScore) {
      best = asset;
      bestScore = score;
    }
  }
  return best;
}
