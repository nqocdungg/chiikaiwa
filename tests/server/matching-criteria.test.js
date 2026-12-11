import { describe, it, expect } from 'vitest';
import {
  rankCandidate,
  compareRank,
} from '../../server/modules/matching/matching-criteria.js';
const profileSnapshot = {
  goal: 'travel',
  interests: ['music', 'sports'],
  nativeLanguageCode: 'vi',
  countryCode: 'VN',
  ageGroup: 'adult',
  gender: 'female',
};
const search = {
  level: 'N3',
  desiredMinutes: 20,
  allowAdjacent: true,
  queuedAt: new Date(0),
  profileSnapshot,
};
describe('BR-01 to BR-03', () => {
  it.each(['countryCode', 'ageGroup', 'gender'])(
    'requires %s in both directions when filtered',
    (key) => {
      const a = { ...search, filters: { [key]: 'required' } };
      const b = { ...search, profileSnapshot: {} };
      expect(rankCandidate(a, b)).toBeNull();
      expect(rankCandidate(b, a)).toBeNull();
    },
  );
  it('requires adjacent levels and mutual opt-in', () => {
    for (const other of [
      { level: 'N1' },
      { level: 'N4', allowAdjacent: false },
    ])
      expect(rankCandidate(search, { ...search, ...other })).toBeNull();
    expect(
      rankCandidate(
        { ...search, allowAdjacent: false },
        { ...search, level: 'N4' },
      ),
    ).toBeNull();
  });
  it('orders all six criteria lexicographically', () => {
    const weak = { goal: 'other', interests: [], nativeLanguageCode: 'en' };
    const candidates = [
      { ...search, level: 'N4' },
      { ...search, desiredMinutes: 30 },
      { ...search, profileSnapshot: { ...profileSnapshot, goal: 'other' } },
      { ...search, profileSnapshot: { ...weak, goal: 'travel' } },
      {
        ...search,
        profileSnapshot: { ...profileSnapshot, nativeLanguageCode: 'en' },
      },
      { ...search, queuedAt: new Date(1) },
      search,
    ];
    const ranks = candidates.map((c) => rankCandidate(search, c));
    for (let i = 1; i < ranks.length; i++)
      expect(compareRank(ranks[i] ?? [], ranks[i - 1] ?? [])).toBeLessThan(0);
  });
});
