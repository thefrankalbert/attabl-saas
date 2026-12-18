import { describe, it, expect } from 'vitest';
import { createVenueService } from '../venue.service';
import { createFakeSupabase } from './helpers/fake-supabase';

const venue = (id: string, tenant: string, createdAt: string, isActive = true) => ({
  id,
  name: `Espace ${id}`,
  tenant_id: tenant,
  created_at: createdAt,
  is_active: isActive,
});

function service() {
  const { client } = createFakeSupabase({
    venues: [
      venue('a-2', 'tenant-A', '2026-02-01'),
      venue('a-1', 'tenant-A', '2026-01-01'),
      venue('a-off', 'tenant-A', '2025-12-01', false),
      venue('b-1', 'tenant-B', '2025-01-01'),
    ],
  });
  return createVenueService(client);
}

describe('venue.service selectVenue (TZ-01)', () => {
  it("lists only the tenant's own active venues, oldest first", async () => {
    const { venues, selected } = await service().selectVenue('tenant-A', undefined);
    expect(venues.map((v) => v.id)).toEqual(['a-1', 'a-2']);
    expect(selected?.id).toBe('a-1');
  });

  it('honours ?venue= when it is one of the tenant venues', async () => {
    const { selected } = await service().selectVenue('tenant-A', 'a-2');
    expect(selected?.id).toBe('a-2');
  });

  it("refuses another tenant's venue and falls back to the default", async () => {
    const { venues, selected } = await service().selectVenue('tenant-A', 'b-1');
    expect(selected?.id).toBe('a-1');
    // witness: the foreign venue really exists, it is just not selectable
    expect(venues.some((v) => v.id === 'b-1')).toBe(false);
    const other = await service().selectVenue('tenant-B', 'b-1');
    expect(other.selected?.id).toBe('b-1');
  });

  it('excludes inactive venues, even when asked for explicitly', async () => {
    const { venues, selected } = await service().selectVenue('tenant-A', 'a-off');
    expect(venues.some((v) => v.id === 'a-off')).toBe(false);
    expect(selected?.id).toBe('a-1');
  });

  it('returns no venue when the tenant has none active', async () => {
    const { client } = createFakeSupabase({
      venues: [venue('x', 'tenant-A', '2026-01-01', false)],
    });
    const res = await createVenueService(client).selectVenue('tenant-A', 'x');
    expect(res.venues).toEqual([]);
    expect(res.selected).toBeUndefined();
  });
});
