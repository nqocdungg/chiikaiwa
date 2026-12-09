import { describe, expect, it } from 'vitest';
import {
  cardKey,
  fields,
  page,
  textField,
  version,
} from '../../server/modules/learning/personal-card-validation.js';
import {
  deckDto,
  manualDto,
} from '../../server/modules/learning/personal-card-service.js';

describe('personal deck and manual card input', () => {
  it('trims text and counts Unicode code points', () => {
    expect(textField('  Bộ riêng  ', 'name', 100)).toBe('Bộ riêng');
    expect(textField('😀'.repeat(100), 'name', 100)).toHaveLength(200);
    expect(() => textField('😀'.repeat(101), 'name', 100)).toThrow();
    expect(() => textField(' \n ', 'front', 2000)).toThrow();
  });

  it('rejects unknown fields, malformed versions and non-canonical card keys', () => {
    expect(() => fields({ name: 'A', ownerKey: 'other' }, ['name'])).toThrow();
    expect(version(0)).toBe(0);
    expect(version('12', true)).toBe(12);
    expect(() => version('01', true)).toThrow();
    expect(() => version(1.5)).toThrow();
    expect(cardKey(`knowledge:${'a'.repeat(24)}`)).toBe(
      `knowledge:${'a'.repeat(24)}`,
    );
    expect(() => cardKey(`knowledge:${'a'.repeat(25)}`)).toThrow();
    expect(() => cardKey(`manual:${'A'.repeat(24)}`)).toThrow();
  });

  it('limits paging and returns only public DTO fields', () => {
    expect(page({ limit: '50' })).toEqual({ size: 50, cursor: undefined });
    expect(() => page({ limit: '51' })).toThrow();
    expect(() => page({ ownerKey: 'other' })).toThrow();
    const row = {
      _id: 'a'.repeat(24),
      ownerKey: 'private',
      name: 'Bộ',
      front: '表',
      back: 'Mặt sau',
      version: 1,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    expect(deckDto(row)).toEqual({
      id: row._id,
      name: 'Bộ',
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(manualDto(row)).toEqual({
      id: row._id,
      cardKey: `manual:${row._id}`,
      front: '表',
      back: 'Mặt sau',
      version: 1,
    });
  });
});
