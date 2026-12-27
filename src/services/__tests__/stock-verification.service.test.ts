import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createStockVerificationService } from '../stock-verification.service';

const mockLogger = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: mockLogger }));

const notify = vi.hoisted(() => ({
  checkAndNotifyLowStock: vi.fn(),
  notifyDestockRecovered: vi.fn(),
}));
vi.mock('@/services/notification.service', () => notify);

type Row = Record<string, unknown>;

/** Base en memoire : les filtres s'appliquent vraiment, l'etat dure d'un passage a l'autre. */
function fakeDb(db: Record<string, Row[]>, failing: Set<string> = new Set()) {
  const deduites: string[] = [];
  const rpc = vi.fn(async (name: string, args: Row) => {
    // Pire cas : le verificateur signale encore la vente au passage suivant.
    if (name === 'verifier_registre_stock') {
      return {
        data: db.orders.map((o) => ({
          tenant_id: o.tenant_id,
          anomalie: 'vente_non_deduite',
          objet: o.id,
        })),
        error: null,
      };
    }
    const id = args.p_order_id as string;
    if (failing.has(id)) return { data: null, error: { message: 'boom' } };
    // destock_order est idempotente.
    if (deduites.includes(id)) return { data: 0, error: null };
    deduites.push(id);
    return { data: 2, error: null };
  });
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const run = () =>
      failing.has(table)
        ? { data: null, error: { message: 'boom' } }
        : { data: (db[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null };
    const where = (f: (r: Row) => boolean) => (filters.push(f), query);
    const query = {
      select: () => query,
      limit: () => query,
      eq: (c: string, v: unknown) => where((r) => r[c] === v),
      in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
      gte: (c: string, v: string) => where((r) => String(r[c]) >= v),
      // Seule forme utilisee : ouvert, ou valide depuis une date.
      or: (expr: string) => {
        const depuis = expr.split('committed_at.gte.')[1].replaceAll('"', '');
        return where((r) => r.status === 'open' || String(r.committed_at ?? '') >= depuis);
      },
      single: async () => {
        const { data, error } = run();
        return { data: data?.[0] ?? null, error };
      },
      then: (ok: (v: unknown) => unknown) => ok(run()),
    };
    return query;
  };
  return { client: { rpc, from } as unknown as SupabaseClient, deduites };
}

const tenant = (id: string, plan = 'pro'): Row => ({
  id,
  subscription_plan: plan,
  subscription_status: 'active',
  trial_ends_at: null,
});
const order = (id: string, tenantId: string): Row => ({
  id,
  tenant_id: tenantId,
  created_at: '2026-12-26T12:00:00+00:00',
});
const movement = (tenantId: string, type: string, at = '2026-12-26T13:00:00+00:00'): Row => ({
  tenant_id: tenantId,
  movement_type: type,
  created_at: at,
});
const run = (client: SupabaseClient) =>
  createStockVerificationService(client).run(new Date('2026-12-27T04:00:00Z'));
const alerte = () => mockLogger.error.mock.calls.filter(([m]) => String(m).includes('anomalies'));

describe('verificateur de nuit : rattrapage des ventes non deduites', () => {
  beforeEach(() => vi.clearAllMocks());

  it('deduit une seule fois, meme si la tache repasse, et previent une fois', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('A')],
      orders: [order('c1', 'A'), order('c2', 'A')],
    });

    expect(await run(client)).toMatchObject({
      rattrapees: 2,
      vente_non_deduite: 0,
      restaurants: 0,
    });
    expect(alerte()).toHaveLength(0);
    expect(mockLogger.warn).toHaveBeenCalledTimes(2);

    expect(await run(client)).toMatchObject({ rattrapees: 0 });
    expect(deduites).toEqual(['c1', 'c2']);
    expect(notify.notifyDestockRecovered.mock.calls).toEqual([['A', 2]]);
    expect(notify.checkAndNotifyLowStock.mock.calls).toEqual([['A']]);
  });

  it.each(['manual_remove', 'physical_count', 'adjustment', 'opening'])(
    'mouvement %s depuis la commande : rien d ecrit, alerte gardee',
    async (type) => {
      const { client, deduites } = fakeDb({
        tenants: [tenant('A')],
        orders: [order('c1', 'A')],
        stock_movements: [movement('A', type)],
      });

      expect(await run(client)).toMatchObject({ rattrapees: 0, vente_non_deduite: 1 });
      expect(deduites).toEqual([]);
      expect(alerte()).toHaveLength(1);
      expect(notify.notifyDestockRecovered).not.toHaveBeenCalled();
    },
  );

  it('inventaire ouvert : rien d ecrit', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('A')],
      orders: [order('c1', 'A')],
      stock_counts: [{ id: 'i1', tenant_id: 'A', status: 'open' }],
    });
    expect(await run(client)).toMatchObject({ rattrapees: 0, vente_non_deduite: 1 });
    expect(deduites).toEqual([]);
  });

  it('inventaire valide depuis la commande, meme sans ecart : rien d ecrit', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('A'), tenant('B')],
      orders: [order('a1', 'A'), order('b1', 'B')],
      stock_counts: [
        { tenant_id: 'A', status: 'committed', committed_at: '2026-12-26T13:00:00+00:00' },
        { tenant_id: 'B', status: 'committed', committed_at: '2026-12-26T11:00:00+00:00' },
      ],
    });
    expect(await run(client)).toMatchObject({ rattrapees: 1, vente_non_deduite: 1 });
    expect(deduites).toEqual(['b1']);
  });

  it('isolation : un autre restaurant, un geste anterieur ou une reception ne bloquent pas', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('A'), tenant('B')],
      orders: [order('a1', 'A'), order('b1', 'B')],
      stock_movements: [
        movement('B', 'manual_remove'),
        movement('A', 'opening', '2026-12-26T11:00:00+00:00'),
        movement('A', 'manual_add'),
      ],
    });
    expect(await run(client)).toMatchObject({
      rattrapees: 1,
      vente_non_deduite: 1,
      restaurants: 1,
    });
    expect(deduites).toEqual(['a1']);
    expect(notify.notifyDestockRecovered.mock.calls).toEqual([['A', 1]]);
  });

  it('restaurant sans la formule stock : ignore', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('S', 'starter')],
      orders: [order('s1', 'S')],
    });
    expect(await run(client)).toMatchObject({ rattrapees: 0, vente_non_deduite: 0 });
    expect(deduites).toEqual([]);
  });

  it('un echec sur une commande n arrete pas les autres', async () => {
    const { client, deduites } = fakeDb(
      { tenants: [tenant('A')], orders: [order('c1', 'A'), order('c2', 'A')] },
      new Set(['c1']),
    );
    expect(await run(client)).toMatchObject({ rattrapees: 1, vente_non_deduite: 1 });
    expect(deduites).toEqual(['c2']);
  });

  it.each(['stock_movements', 'stock_counts'])(
    'lecture de %s en echec : pas de rattrapage, alerte gardee',
    async (table) => {
      const { client, deduites } = fakeDb(
        { tenants: [tenant('A')], orders: [order('c1', 'A')] },
        new Set([table]),
      );
      expect(await run(client)).toMatchObject({ rattrapees: 0, vente_non_deduite: 1 });
      expect(deduites).toEqual([]);
      expect(alerte()).toHaveLength(1);
    },
  );
});
