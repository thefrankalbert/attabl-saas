import { describe, expect, it } from 'vitest';
import { resolveSelectedVenue, sortVenues } from '../venue-selection';

const mine = [
  { id: 'v-b', name: 'Bar', created_at: '2026-02-01T00:00:00Z' },
  { id: 'v-c', name: 'Chambres', created_at: '2026-01-01T00:00:00Z' },
  { id: 'v-a', name: 'Alpha', created_at: '2026-01-01T00:00:00Z' },
];

describe('sortVenues', () => {
  it('orders by created_at then name, whatever the input order', () => {
    expect(sortVenues(mine).map((v) => v.id)).toEqual(['v-a', 'v-c', 'v-b']);
    expect(sortVenues([...mine].reverse()).map((v) => v.id)).toEqual(['v-a', 'v-c', 'v-b']);
  });
});

describe('resolveSelectedVenue', () => {
  it('defaults to the first venue in stable order, not venues[0]', () => {
    expect(resolveSelectedVenue(mine, undefined)?.id).toBe('v-a');
    expect(mine[0].id).toBe('v-b');
  });

  it('honours a param that belongs to the tenant', () => {
    expect(resolveSelectedVenue(mine, 'v-b')?.id).toBe('v-b');
  });

  it('refuses another tenant venue id and falls back to the default', () => {
    expect(resolveSelectedVenue(mine, 'venue-of-another-tenant')?.id).toBe('v-a');
  });

  it('falls back on empty or repeated params', () => {
    expect(resolveSelectedVenue(mine, '')?.id).toBe('v-a');
    expect(resolveSelectedVenue(mine, ['v-b', 'v-c'])?.id).toBe('v-a');
  });

  it('returns undefined when the tenant has no venue', () => {
    expect(resolveSelectedVenue([], 'v-b')).toBeUndefined();
  });
});
