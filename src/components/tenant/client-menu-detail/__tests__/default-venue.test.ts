import { describe, it, expect } from 'vitest';
import { resolveDefaultVenueId } from '../default-venue';
import type { Menu, Table, Venue, Zone } from '@/types/admin.types';

const venues = [
  { id: 'pano', slug: 'panorama' },
  { id: 'lobby', slug: 'lobby' },
] as Venue[];
const menus = [
  { slug: 'carte-panorama', venue_id: 'pano' },
  { slug: 'snacks', venue_id: 'lobby' },
  { slug: 'boissons', venue_id: null },
] as unknown as Menu[];
const zones = [
  { id: 'zp', venue_id: 'pano' },
  { id: 'zl', venue_id: 'lobby' },
] as Zone[];
const tables = [
  { table_number: 'P01', zone_id: 'zp' },
  { table_number: 'LE10', zone_id: 'zl' },
] as Table[];
const base = { venues, menus, zones, tables };

describe('resolveDefaultVenueId', () => {
  it('uses the table space when the link lost ?v= (bottom Menu button)', () => {
    expect(resolveDefaultVenueId({ ...base, tableNumber: 'LE10' })).toBe('lobby');
  });

  it('lets ?v= win over the table', () => {
    expect(resolveDefaultVenueId({ ...base, venueSlug: 'panorama', tableNumber: 'LE10' })).toBe(
      'pano',
    );
  });

  it('keeps the carte opened on purpose, even from another space', () => {
    expect(
      resolveDefaultVenueId({ ...base, menuSlug: 'carte-panorama', tableNumber: 'LE10' }),
    ).toBe('pano');
  });

  it('does not filter when the opened carte is shared', () => {
    expect(
      resolveDefaultVenueId({ ...base, menuSlug: 'boissons', tableNumber: 'LE10' }),
    ).toBeNull();
  });

  it('does not filter without a table, or with an unknown one', () => {
    expect(resolveDefaultVenueId(base)).toBeNull();
    expect(resolveDefaultVenueId({ ...base, tableNumber: 'X9' })).toBeNull();
  });

  it('does not filter to a space that has no carte of its own', () => {
    expect(
      resolveDefaultVenueId({ ...base, menus: menus.slice(0, 1), tableNumber: 'LE10' }),
    ).toBeNull();
  });
});
