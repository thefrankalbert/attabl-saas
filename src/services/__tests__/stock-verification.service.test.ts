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
  const ors: string[] = [];
  const selects: string[] = [];
  // Sauf indication, chaque vente est un plat fait de riz.
  db.order_items ??= db.orders.map((o) => line(o.id as string, o.tenant_id as string, 'plat'));
  db.recipes ??= db.tenants.map((t) => recipe(t.id as string, 'plat', 'riz'));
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
      select: (colonnes: string) => (selects.push(colonnes), query),
      limit: () => query,
      eq: (c: string, v: unknown) => where((r) => r[c] === v),
      in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
      gte: (c: string, v: string) => where((r) => String(r[c]) >= v),
      // Seule forme utilisee : inventaire ouvert, ou valide depuis une date.
      or: (expr: string, opts: { referencedTable: string }) => {
        ors.push(`${opts.referencedTable} ${expr}`);
        const depuis = expr.split('committed_at.gte.')[1].replaceAll('"', '');
        return where((r) => {
          const c = r[opts.referencedTable] as Row;
          return c.status === 'open' || String(c.committed_at ?? '') >= depuis;
        });
      },
      single: async () => {
        const { data, error } = run();
        return { data: data?.[0] ?? null, error };
      },
      then: (ok: (v: unknown) => unknown) => ok(run()),
    };
    return query;
  };
  return { client: { rpc, from } as unknown as SupabaseClient, deduites, ors, selects };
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
const line = (orderId: string, tenantId: string, plat: string): Row => ({
  order_id: orderId,
  tenant_id: tenantId,
  menu_item_id: plat,
});
const recipe = (tenantId: string, plat: string, produit: string): Row => ({
  tenant_id: tenantId,
  menu_item_id: plat,
  ingredient_id: produit,
});
const count = (tenantId: string, status: string, at?: string, produit = 'riz'): Row => ({
  id: 'i1',
  tenant_id: tenantId,
  ingredient_id: produit,
  stock_counts: { status, committed_at: at },
});
const movement = (
  tenantId: string,
  type: string,
  at = '2026-12-26T13:00:00+00:00',
  produit = 'riz',
): Row => ({
  tenant_id: tenantId,
  ingredient_id: produit,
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

  it.each(['manual_remove', 'physical_count', 'adjustment', 'opening', 'loss'])(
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
      stock_count_lines: [count('A', 'open')],
    });
    expect(await run(client)).toMatchObject({ rattrapees: 0, vente_non_deduite: 1 });
    expect(deduites).toEqual([]);
  });

  it('previent un restaurant avant de deduire les ventes du suivant', async () => {
    const { client, deduites } = fakeDb({
      tenants: [tenant('A'), tenant('B')],
      orders: [order('a1', 'A'), order('b1', 'B'), order('a2', 'A')],
    });
    const faitesALAvis: string[][] = [];
    notify.notifyDestockRecovered.mockImplementation(async () => {
      faitesALAvis.push([...deduites]);
    });
    await run(client);
    expect(faitesALAvis).toEqual([
      ['a1', 'a2'],
      ['a1', 'a2', 'b1'],
    ]);
  });

  it('inventaire valide depuis la commande, meme sans ecart : rien d ecrit', async () => {
    const { client, deduites, ors, selects } = fakeDb({
      tenants: [tenant('A'), tenant('B')],
      orders: [order('a1', 'A'), order('b1', 'B')],
      stock_count_lines: [
        count('A', 'committed', '2026-12-26T13:00:00+00:00'),
        count('B', 'committed', '2026-12-26T11:00:00+00:00'),
      ],
    });
    expect(await run(client)).toMatchObject({ rattrapees: 1, vente_non_deduite: 1 });
    expect(deduites).toEqual(['b1']);
    // La chaine envoyee telle quelle a PostgREST.
    expect(ors[0]).toBe('stock_counts status.eq.open,committed_at.gte."2026-12-26T12:00:00+00:00"');
    expect(selects).toContain('id, stock_counts!inner(status, committed_at)');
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

  // Vente c1 : poulet (plat p1) et, pour certains cas, tomate (plat p2).
  const vente = (plats: string[], extra: Record<string, Row[]>) =>
    fakeDb({
      tenants: [tenant('A')],
      orders: [order('c1', 'A')],
      order_items: plats.map((p) => line('c1', 'A', p)),
      recipes: [recipe('A', 'p1', 'poulet'), recipe('A', 'p2', 'tomate')],
      ...extra,
    });
  const perte = (produit: string) => ({
    stock_movements: [movement('A', 'loss', undefined, produit)],
  });

  it.each([
    ['perte sur un autre produit', ['p1'], perte('tomate'), 1],
    ['perte sur un produit de la vente', ['p1'], perte('poulet'), 0],
    ['deux produits dont un corrige', ['p1', 'p2'], perte('tomate'), 0],
    [
      'inventaire d un autre produit',
      ['p1'],
      { stock_count_lines: [count('A', 'open', undefined, 'tomate')] },
      1,
    ],
    ['vente sans produit connu', ['inconnu'], {}, 0],
  ])('%s', async (_cas, plats, extra, attendu) => {
    const { client, deduites } = vente(plats, extra);
    expect(await run(client)).toMatchObject({
      rattrapees: attendu,
      vente_non_deduite: 1 - attendu,
    });
    expect(deduites).toHaveLength(attendu);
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

  it.each(['order_items', 'recipes', 'stock_movements', 'stock_count_lines'])(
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
