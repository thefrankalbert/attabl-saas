import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchRestaurantDayStart, getServiceDayStart, serviceDayOffsetMs } from '@/lib/service-day';

const SIX_HOURS = 6 * 60 * 60 * 1000;
const iso = (d: Date) => d.toISOString();

function clientReturning(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn().mockResolvedValue(result);
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

describe('getServiceDayStart', () => {
  // Memes instants que supabase/tests/rls/lot2_journee_pour_tous_et_garde.test.sql.
  it('avant la bascule : la journee a commence la veille', () => {
    const now = new Date('2026-11-29T04:30:00Z'); // 05:30 a Douala
    expect(iso(getServiceDayStart('Africa/Douala', SIX_HOURS, 0, now))).toBe(
      '2026-11-28T05:00:00.000Z',
    );
  });

  it('pile sur la bascule : la journee commence a cet instant', () => {
    const now = new Date('2026-11-29T05:00:00Z');
    expect(iso(getServiceDayStart('Africa/Douala', SIX_HOURS, 0, now))).toBe(
      '2026-11-29T05:00:00.000Z',
    );
  });

  it('en soiree : la journee a commence le jour meme', () => {
    const now = new Date('2026-11-29T22:15:00Z'); // 23:15 a Douala
    expect(iso(getServiceDayStart('Africa/Douala', SIX_HOURS, 0, now))).toBe(
      '2026-11-29T05:00:00.000Z',
    );
  });

  it('temoin : sans bascule, la journee commence a minuit du restaurant', () => {
    const now = new Date('2026-11-29T04:30:00Z');
    expect(iso(getServiceDayStart('Africa/Abidjan', 0, 0, now))).toBe('2026-11-29T00:00:00.000Z');
    // Et pas a la bascule de 6 h : les deux reglages donnent deux journees.
    expect(iso(getServiceDayStart('Africa/Abidjan', SIX_HOURS, 0, now))).toBe(
      '2026-11-28T06:00:00.000Z',
    );
  });

  it('journees precedentes : une journee entiere plus tot', () => {
    const now = new Date('2026-11-29T04:30:00Z');
    expect(iso(getServiceDayStart('Africa/Douala', SIX_HOURS, 6, now))).toBe(
      '2026-11-22T05:00:00.000Z',
    );
  });
});

describe('serviceDayOffsetMs', () => {
  it('retrouve l heure de bascule a partir du debut de journee rendu par la base', () => {
    expect(serviceDayOffsetMs(new Date('2026-11-28T05:00:00Z'), 'Africa/Douala')).toBe(SIX_HOURS);
    expect(serviceDayOffsetMs(new Date('2026-11-28T23:00:00Z'), 'Africa/Douala')).toBe(0);
  });
});

describe('fetchRestaurantDayStart', () => {
  it('lit la fonction de la base, bornee au restaurant', async () => {
    const { client, rpc } = clientReturning({ data: '2026-11-28T05:00:00+00:00', error: null });
    const start = await fetchRestaurantDayStart(client, 'tenant-1');
    expect(rpc).toHaveBeenCalledWith('get_restaurant_day_start', { p_tenant_id: 'tenant-1' });
    expect(start?.toISOString()).toBe('2026-11-28T05:00:00.000Z');
  });

  it('rend null si la base refuse, ne repond rien ou repond une date illisible', async () => {
    expect(
      await fetchRestaurantDayStart(
        clientReturning({ data: null, error: { message: 'x' } }).client,
        't',
      ),
    ).toBeNull();
    expect(
      await fetchRestaurantDayStart(clientReturning({ data: null, error: null }).client, 't'),
    ).toBeNull();
    expect(
      await fetchRestaurantDayStart(clientReturning({ data: 'hier', error: null }).client, 't'),
    ).toBeNull();
  });
});
