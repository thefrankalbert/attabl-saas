// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseTopItems, useReportData } from '../useReportData';

// Lot 2, decision 6 : sans `reports.money`, l'ecran des rapports ne demande que
// la fonction de carte `get_top_items`, et n'ecoute pas la table `orders`.

const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
const realtime = vi.hoisted(() => ({ calls: [] as Array<{ enabled?: boolean }> }));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === 'get_top_items') {
        return {
          data: [
            { item_id: 'a', item_name: 'Poulet', quantity_sold: '4', revenue: null },
            { item_id: 'b', item_name: 'Jus', quantity_sold: 2, revenue: 3000 },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    }),
  }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useRealtimeSubscription', () => ({
  useRealtimeSubscription: (opts: { enabled?: boolean }) => {
    realtime.calls.push(opts);
  },
}));

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

const MONEY_RPCS = [
  'get_category_breakdown',
  'get_daily_revenue',
  'get_order_summary',
  'get_server_performance',
];

beforeEach(() => {
  rpcCalls.length = 0;
  realtime.calls.length = 0;
});

describe('useReportData - rapports de la carte sans reports.money', () => {
  it('withMoney faux : le seul appel est get_top_items (limite 20), aucune fonction d argent', async () => {
    const { result } = renderHook(() => useReportData('t1', '7d', 'Africa/Ouagadougou', false), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // L'horloge du restaurant (journee de service), puis la seule fonction de carte.
    expect(rpcCalls.map((c) => c.name)).toEqual(['get_restaurant_day_start', 'get_top_items']);
    expect(rpcCalls[1].args.p_limit).toBe(20);
    for (const name of MONEY_RPCS) expect(rpcCalls.map((c) => c.name)).not.toContain(name);
    const data = result.current.data!;
    expect(data.topItems.map((t) => t.quantity)).toEqual([4, 2]);
    expect(data.dailyStats).toEqual([]);
    expect(data.categories).toEqual([]);
    expect(data.serverStats).toEqual([]);
  });

  it('withMoney faux : aucun abonnement temps reel sur orders', async () => {
    const { result } = renderHook(() => useReportData('t1', '7d', 'Africa/Ouagadougou', false), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(realtime.calls.length).toBeGreaterThan(0);
    expect(realtime.calls.every((c) => c.enabled === false)).toBe(true);
  });

  it('temoin, withMoney vrai : les fonctions d argent SONT appelees et le temps reel est actif', async () => {
    const { result } = renderHook(() => useReportData('t1', '7d', 'Africa/Ouagadougou', true), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const names = rpcCalls.map((c) => c.name);
    for (const name of MONEY_RPCS) expect(names).toContain(name);
    expect(rpcCalls.find((c) => c.name === 'get_top_items')?.args.p_limit).toBe(5);
    expect(realtime.calls.some((c) => c.enabled === true)).toBe(true);
  });
});

describe('parseTopItems', () => {
  it('garde revenue a null (jamais 0) quand la base ne rend aucun montant', () => {
    const items = parseTopItems([
      { item_id: 'a', item_name: 'Poulet', quantity_sold: '4', revenue: null },
      { item_id: 'b', item_name: 'Riz', quantity_sold: 1 },
    ]);
    expect(items.map((i) => i.revenue)).toEqual([null, null]);
    expect(items[0].quantity).toBe(4);
  });

  it('temoin : un montant present est converti en nombre, y compris 0', () => {
    const items = parseTopItems([
      { item_id: 'b', item_name: 'Jus', quantity_sold: 2, revenue: '3000' },
      { item_id: 'c', item_name: 'Eau', quantity_sold: 1, revenue: 0 },
    ]);
    expect(items.map((i) => i.revenue)).toEqual([3000, 0]);
  });
});
