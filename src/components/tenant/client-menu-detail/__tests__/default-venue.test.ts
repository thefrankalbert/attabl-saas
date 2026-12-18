import { describe, it, expect } from 'vitest';
import { menusForVenue, resolveDefaultVenueId, resolveTableVenueId } from '../default-venue';
import type { Menu, Table, Venue, Zone } from '@/types/admin.types';

const venues = [
  { id: 'pano', slug: 'panorama' },
  { id: 'lobby', slug: 'lobby' },
] as Venue[];
const menus = [
  { id: 'm1', slug: 'carte-panorama', venue_id: 'pano' },
  { id: 'm2', slug: 'snacks', venue_id: 'lobby' },
  { id: 'm3', slug: 'boissons', venue_id: null },
] as unknown as Menu[];
const zones = [
  { id: 'zp', venue_id: 'pano' },
  { id: 'zl', venue_id: 'lobby' },
] as Zone[];
const tables = [
  { table_number: 'P01', zone_id: 'zp' },
  { table_number: 'LE10', zone_id: 'zl' },
] as Table[];

describe('resolveDefaultVenueId (browsing)', () => {
  it('uses the space of the link (?v=)', () => {
    expect(resolveDefaultVenueId({ venues, menus, venueSlug: 'panorama' })).toBe('pano');
  });

  it('uses the space of the carte opened on purpose (?menu=)', () => {
    expect(resolveDefaultVenueId({ venues, menus, menuSlug: 'carte-panorama' })).toBe('pano');
  });

  it('does not filter when the opened carte is shared, or nothing is asked', () => {
    expect(resolveDefaultVenueId({ venues, menus, menuSlug: 'boissons' })).toBeNull();
    expect(resolveDefaultVenueId({ venues, menus })).toBeNull();
  });
});

describe('resolveTableVenueId (seated)', () => {
  const base = { menus, zones, tables };

  it('gives the space of the table, and another space for another table', () => {
    expect(resolveTableVenueId({ ...base, tableNumber: 'LE10' })).toBe('lobby');
    expect(resolveTableVenueId({ ...base, tableNumber: 'P01' })).toBe('pano');
  });

  it('gives nothing without a table, or with an unknown one (another restaurant)', () => {
    expect(resolveTableVenueId(base)).toBeNull();
    expect(resolveTableVenueId({ ...base, tableNumber: null })).toBeNull();
    expect(resolveTableVenueId({ ...base, tableNumber: 'X9' })).toBeNull();
  });

  it('gives nothing for a space that has no carte of its own', () => {
    expect(
      resolveTableVenueId({ ...base, menus: menus.slice(0, 1), tableNumber: 'LE10' }),
    ).toBeNull();
  });
});

describe('menusForVenue', () => {
  const withChild = [
    ...menus,
    { id: 'm4', slug: 'brunch', venue_id: null, parent_menu_id: 'm1' },
    { id: 'm5', slug: 'tapas', venue_id: null, parent_menu_id: 'm2' },
  ] as unknown as Menu[];

  it('keeps the space cartes, the shared ones and the sub-cartes of those', () => {
    expect(menusForVenue(withChild, 'lobby').map((m) => m.slug)).toEqual([
      'snacks',
      'boissons',
      'tapas',
    ]);
  });

  it('drops the cartes of the other spaces (witness: Panorama sees the other set)', () => {
    expect(menusForVenue(withChild, 'pano').map((m) => m.slug)).toEqual([
      'carte-panorama',
      'boissons',
      'brunch',
    ]);
  });
});
