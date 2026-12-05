import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assets,
  getAsset,
  getIslandTemplate,
  resolveTopicLandmark,
  searchAssets,
} from '../../shared/asset-library/registry.js';

describe('asset registry', () => {
  it('binds each approved landmark to its own reusable scene independently of topic data', () => {
    const landmarks = searchAssets({ type: 'landmark' }).filter(
      (asset) => asset.styleVersion === 'pastel-v1',
    );
    const sceneIds = new Set();
    for (const landmark of landmarks) {
      const scene = getAsset(landmark.companionId);
      expect(scene).toMatchObject({ type: 'scene', landmarkId: landmark.id });
      const first = resolveTopicLandmark({
        id: 'new-seeded-topic',
        title: 'Một nội dung hoàn toàn mới',
        landmarkAssetId: landmark.id,
      });
      const second = resolveTopicLandmark({
        id: 'another-topic',
        title: 'Nội dung và mã khác',
        topicKey: 'unrelated-key',
        landmarkAssetId: landmark.id,
      });
      expect(first.companionId).toBe(scene?.id);
      expect(second.companionId).toBe(scene?.id);
      sceneIds.add(scene?.id);
      expect(scene?.path).toMatch(/^library\/island\/scenes\//u);
      expect(
        readFileSync(
          new URL('../../client/src/assets/' + scene?.path, import.meta.url),
        ).length,
      ).toBeGreaterThan(0);
    }
    expect(sceneIds.size).toBe(landmarks.length);
  });

  it('registers all approved landmarks once with their original dimensions and anchors', () => {
    const landmarks = searchAssets({
      type: 'landmark',
      includeDeprecated: true,
    });
    const approved = landmarks.filter(
      (asset) => asset.styleVersion === 'pastel-v1',
    );
    expect(approved.length).toBeGreaterThanOrEqual(20);
    for (const asset of approved) {
      const binary = readFileSync(
        new URL('../../client/public' + asset.path, import.meta.url),
      );
      expect(binary.toString('ascii', 1, 4)).toBe('PNG');
      expect(binary.readUInt32BE(16)).toBe(asset.width);
      expect(binary.readUInt32BE(20)).toBe(asset.height);
    }
    expect(new Set(assets.map(({ id }) => id)).size).toBe(assets.length);
    expect(getAsset('landmark_cafe_001')).toMatchObject({
      id: 'landmark_cafe_001',
      styleVersion: 'pastel-v1',
      width: 512,
      height: 512,
      anchor: { x: 0.5, y: 0.8984375 },
    });
    expect(
      getIslandTemplate('island_template_chiikaiwa_001')?.anchors,
    ).toHaveLength(5);
  });

  it('searches accent-insensitively and filters by category', () => {
    expect(
      searchAssets({
        type: 'landmark',
        category: 'cafe',
        query: 'quan ca phe',
      }).map(({ id }) => id),
    ).toEqual(['landmark_cafe_001']);
    expect(
      searchAssets({
        type: 'landmark',
        category: 'clinic',
        query: 'quan ca phe',
      }),
    ).toEqual([]);
  });

  it('prefers an explicit choice, then legacy assignments, suggestions, and the default', () => {
    const topic = {
      contentId: 'b56b39e30e8337dcc5f4be53',
      title: 'Quán cà phê',
    };
    expect(
      resolveTopicLandmark({ ...topic, landmarkAssetId: 'landmark_bakery_001' })
        .id,
    ).toBe('landmark_bakery_001');
    expect(
      resolveTopicLandmark({
        ...topic,
        landmarkAssetId: 'mascot_chiikawa_visitor',
      }).id,
    ).toBe('landmark_cafe_001');
    expect(resolveTopicLandmark({ title: 'Khám bệnh ở Nhật' }).id).toBe(
      'landmark_clinic_001',
    );
    expect(
      resolveTopicLandmark({ topicKey: 'station', title: 'Một đề tài mới' }).id,
    ).toBe('landmark_station_001');
    expect(resolveTopicLandmark({ title: 'Một đề tài mới' }).id).toBe(
      'landmark_cottage_001',
    );
  });
});
