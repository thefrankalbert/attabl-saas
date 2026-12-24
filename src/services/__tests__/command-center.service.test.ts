import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { createCommandCenterService } from '../command-center.service';

const T = '22222222-2222-4222-a222-222222222222';
const CLOCK = { id: T, timezone: 'Africa/Douala', service_day_start_hour: 6 };

/** Faux client: `payments` renvoie `total` lignes, par pages selon `.range()`. */
function makeSupabase(total: number) {
  const calls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    calls.push({ table, filters });
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'order', 'limit']) chain[m] = () => chain;
    for (const m of ['in', 'gte', 'lt']) {
      chain[m] = (c: string, v: unknown) => {
        filters.push([c, v]);
        return chain;
      };
    }
    chain.range = async (a: number, b: number) => {
      if (table !== 'payments') return { data: [], error: null };
      const rows = [];
      for (let i = a; i <= Math.min(b, total - 1); i++) {
        rows.push({
          tenant_id: T,
          order_id: 'o1',
          amount: 100,
          status: 'completed',
          created_at: '2026-11-21T10:00:00Z',
          orders: { display_currency: 'XOF', service_type: 'takeaway' },
        });
      }
      return { data: rows, error: null };
    };
    chain.then = (ok: (v: unknown) => unknown) => ok({ data: [], error: null });
    return chain;
  };
  return { supabase: { from } as unknown as SupabaseClient, calls };
}

describe('createCommandCenterService.loadChart', () => {
  it('lit TOUTES les pages du registre (la reponse PostgREST est plafonnee a 1000)', async () => {
    const { supabase } = makeSupabase(2500);
    const chart = await createCommandCenterService(supabase).loadChart(
      [CLOCK],
      '90d',
      new Date('2026-11-22T12:00:00Z'),
    );
    // Reponse regroupee par jour: 90 points quel que soit le volume.
    expect(chart.data).toHaveLength(90);
    expect(chart.data.find((d) => d.date === '2026-11-21')).toEqual({
      date: '2026-11-21',
      surplace: 0,
      emporter: 250_000,
    });
    expect(chart.truncated).toBe(false);
  });

  it('plafond de pages atteint: les chiffres sont declares incomplets', async () => {
    const { supabase } = makeSupabase(50_001);
    const chart = await createCommandCenterService(supabase).loadChart(
      [CLOCK],
      '90d',
      new Date('2026-11-22T12:00:00Z'),
    );
    expect(chart.data.reduce((n, d) => n + d.emporter, 0)).toBe(5_000_000);
    expect(chart.truncated).toBe(true);
  });

  it('borne chaque lecture aux restaurants demandes', async () => {
    const { supabase, calls } = makeSupabase(1);
    await createCommandCenterService(supabase).loadChart(
      [CLOCK],
      '90d',
      new Date('2026-11-22T12:00:00Z'),
    );
    for (const c of calls) expect(c.filters).toContainEqual(['tenant_id', [T]]);
  });
});
