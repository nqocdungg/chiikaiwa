import { getIslandTemplate } from '../../../../shared/asset-library/registry.js';

const template = getIslandTemplate('island_template_chiikaiwa_001');
if (!template) throw new Error('Missing Chiikaiwa island template');

export const islandTemplate = template;
export const islandAnchors = template.anchors;
export const topicsPerIsland = islandAnchors.length;
