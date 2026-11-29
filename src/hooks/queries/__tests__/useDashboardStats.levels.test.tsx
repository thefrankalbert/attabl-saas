// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useDashboardStats } from '../useDashboardStats';

// Lot 2 : le niveau de lecture de l'argent decide QUELLES requetes partent.
// Aucune requete que la base refuserait ou amputerait.

interface Query {
  table: string;
  opts?: unknown;
  calls: Array<[string, unknown, unknown]>;
}
const queries: Query[] = [];
const rpcs: Array<{ name: string; args: Record<string, unknown> }> = [];
const rpcData = vi.hoisted(() => ({
  serviceDayStart: '2099-01-01T06:00:00.000Z' as unknown,
  restaurantDayStart: null as unknown,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      if (name === 'get_service_day_start') return { data: rpcData.serviceDayStart, error: null };
      if (name === 'get_restaurant_day_start') {
        return { data: rpcData.restaurantDayStart, error: null };
      }
      if (name === 'get_my_sales') {
        return {
          data: [{ nature: 'commandes', moyen: null, nombre: 4, montant: 12000 }],
          error: null,
        };
      }
      return { data: null, error: null };
    }),
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      const q: Query = { table, calls: [] };
      queries.push(q);
      c.select = vi.fn((_cols: string, opts?: unknown) => {
        q.opts = opts;
        return c;
      });
      for (const m of ['eq', 'gte', 'lt', 'order', 'limit', 'in'])
        c[m] = vi.fn((a: unknown, b?: unknown) => {
          q.calls.push([m, a, b]);
          return c;
        });
      c.then = (ok: (v: { data: unknown[]; error: null; count: number }) => unknown) =>
        ok({ data: [], error: null, count: 7 });
      return c;
    },
  }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

const tables = () => queries.map((q) => q.table);
const gteBounds = (table: string) =>
  queries
    .filter((q) => q.table === table)
    .flatMap((q) => q.calls.filter(([m, col]) => m === 'gte' && col === 'created_at'))
    .map(([, , v]) => v);

beforeEach(() => {
  queries.length = 0;
  rpcs.length = 0;
  rpcData.serviceDayStart = '2099-01-01T06:00:00.000Z';
  rpcData.restaurantDayStart = null;
});

describe('useDashboardStats - niveaux de lecture', () => {
  it('L1 : "aujourd hui" et "hier" suivent la journee de SERVICE du restaurant (06:00), pas minuit', async () => {
    // Journee en cours : commencee a 06:00 a Douala (05:00 UTC).
    const start = new Date(Date.now() - 2 * 60 * 60 * 1000);
    start.setUTCHours(5, 0, 0, 0);
    if (start.getTime() > Date.now()) start.setUTCDate(start.getUTCDate() - 1);
    rpcData.restaurantDayStart = start.toISOString();
    const { result } = renderHook(
      () => useDashboardStats('t1', true, undefined, 'Africa/Douala', 'today', 'L1'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const bounds = gteBounds('orders') as string[];
    // Aujourd'hui (deux fois) puis hier : exactement 24 heures plus tot.
    expect(bounds.filter((b) => b === start.toISOString())).toHaveLength(2);
    expect(bounds).toContain(new Date(start.getTime() - 24 * 60 * 60 * 1000).toISOString());
    // Temoin : aucune borne a minuit de Douala (23:00 UTC).
    expect(bounds.some((b) => b.endsWith('T23:00:00.000Z'))).toBe(false);
  });

  it('L3 (cuisine) : aucune requete orders, payments ni order_items ; les tickets de cuisine sont comptes', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, undefined, 'today', 'L3'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(tables()).not.toContain('orders');
    expect(tables()).not.toContain('payments');
    expect(tables()).not.toContain('order_items');
    expect(tables()).toContain('kitchen_orders');
    expect(rpcs).toEqual([]);
    const k = queries.find((q) => q.table === 'kitchen_orders')!;
    expect(k.opts).toEqual({ count: 'exact', head: true });
    // Memes 24 heures glissantes que l'ecran cuisine : un vieux ticket jamais
    // clos ne gonfle plus la tuile (elle affichait 7 quand l'ecran en montrait 2).
    const [since] = gteBounds('kitchen_orders') as string[];
    const age = Date.now() - new Date(since).getTime();
    expect(age).toBeGreaterThan(24 * 60 * 60 * 1000 - 60_000);
    expect(age).toBeLessThan(24 * 60 * 60 * 1000 + 60_000);
    expect(result.current.data?.stats.ordersToday).toBe(7);
    expect(result.current.data?.stats.revenueToday).toBe(0);
    expect(result.current.data?.recentOrders).toEqual([]);
  });

  it('L2 (salle sans caisse) : seul rpc(get_my_sales), aucune requete orders ni payments', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, undefined, 'today', 'L2'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // La journee de service est lue en base, puis `get_my_sales` part de la.
    expect(rpcs.map((r) => r.name)).toEqual(['get_restaurant_day_start', 'get_my_sales']);
    expect(tables()).not.toContain('orders');
    expect(tables()).not.toContain('payments');
    expect(tables()).not.toContain('kitchen_orders');
    expect(result.current.data?.stats.ordersToday).toBe(4);
    expect(result.current.data?.stats.revenueToday).toBe(0);
  });

  it('L2 : "mes commandes du jour" part de la journee de SERVICE rendue par la base, pas de minuit', async () => {
    rpcData.restaurantDayStart = '2026-11-28T05:00:00+00:00';
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, 'Africa/Douala', 'today', 'L2'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcs.find((r) => r.name === 'get_my_sales')?.args.p_start).toBe(
      '2026-11-28T05:00:00.000Z',
    );
  });

  it('compteur "cuisine" pour un membre L2 (chef avec reports.own) : les tickets, pas get_my_sales', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, undefined, 'today', 'L2', 'kitchen'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(tables()).toContain('kitchen_orders');
    expect(rpcs).toEqual([]);
    expect(result.current.data?.stats.ordersToday).toBe(7);
  });

  it('compteur "aucun" (serveur sans reports.own) : get_my_sales n est PAS appelee (elle refuserait)', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, undefined, 'today', 'L2', 'none'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcs).toEqual([]);
    expect(tables()).not.toContain('kitchen_orders');
  });

  it('L4 : aucune requete sur les commandes, les paiements ni la cuisine, aucun appel de fonction', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, undefined, 'today', 'L4'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const t of ['orders', 'payments', 'order_items', 'kitchen_orders']) {
      expect(tables()).not.toContain(t);
    }
    expect(rpcs).toEqual([]);
    expect(result.current.data?.stats.ordersToday).toBe(0);
  });

  it('L1c (caisse) : la borne de "aujourd hui" est l instant rendu par get_service_day_start, pas minuit, et pas de veille', async () => {
    rpcData.serviceDayStart = '2026-11-28T06:00:00.000Z';
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, 'Africa/Ouagadougou', 'today', 'L1c'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcs).toEqual([{ name: 'get_service_day_start', args: { p_tenant_id: 't1' } }]);
    const bounds = gteBounds('orders');
    expect(bounds.length).toBeGreaterThan(0);
    // Toutes les requetes de la journee partent de 06:00, aucune de minuit.
    for (const b of bounds) expect(b).toBe('2026-11-28T06:00:00.000Z');
    // Pas de requete "hier" (borne haute) ni de paiements.
    const orderQueries = queries.filter((q) => q.table === 'orders');
    expect(orderQueries.every((q) => !q.calls.some(([m]) => m === 'lt'))).toBe(true);
    expect(orderQueries).toHaveLength(2);
    expect(tables()).not.toContain('payments');
    expect(result.current.data?.stats.revenueToday).toBe(0);
  });

  it('L1c, periode demandee 7d : la periode est ramenee a aujourd hui (seule la journee est lisible en entier)', async () => {
    rpcData.serviceDayStart = '2026-11-28T06:00:00.000Z';
    const { result } = renderHook(
      () => useDashboardStats('t1', false, undefined, 'Africa/Ouagadougou', '7d', 'L1c'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const b of gteBounds('orders')) expect(b).toBe('2026-11-28T06:00:00.000Z');
  });

  it('temoin L1 : commandes, paiements et veille sont lus, sans get_service_day_start (borne de caisse)', async () => {
    const { result } = renderHook(
      () => useDashboardStats('t1', true, undefined, 'Africa/Ouagadougou', 'today', 'L1'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(tables()).toContain('orders');
    expect(tables()).toContain('payments');
    // La journee de tous les ecrans, jamais la borne de CAISSE.
    expect(rpcs).toEqual([{ name: 'get_restaurant_day_start', args: { p_tenant_id: 't1' } }]);
    // Trois lectures de commandes : aujourd hui, liste, hier (avec borne haute).
    const orderQueries = queries.filter((q) => q.table === 'orders');
    expect(orderQueries).toHaveLength(3);
    expect(orderQueries.some((q) => q.calls.some(([m]) => m === 'lt'))).toBe(true);
  });
});
