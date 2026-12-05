import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CHART_NEUTRAL } from '@/lib/design-tokens';
import { buildCategorySlices, fetchDashboardInsights, selectTopDishes } from '../insights';

const row = (category: string, revenue: number) => ({ category, revenue });

describe('buildCategorySlices', () => {
  it('au plus 4 tranches + "Autres" en gris neutre, pourcentages sur le total', () => {
    const slices = buildCategorySlices(
      [row('A', 400), row('B', 300), row('C', 150), row('D', 100), row('E', 30), row('F', 20)],
      'Autres',
    );
    expect(slices.map((s) => s.name)).toEqual(['A', 'B', 'C', 'D', 'Autres']);
    expect(slices.map((s) => s.percent)).toEqual([40, 30, 15, 10, 5]);
    const others = slices[4];
    expect(others).toMatchObject({ value: 50, isOthers: true, fill: CHART_NEUTRAL });
    // Les tranches nommees prennent la palette, jamais le gris.
    expect(slices.slice(0, 4).every((s) => s.fill !== CHART_NEUTRAL)).toBe(true);
  });

  it('la somme des pourcentages fait toujours 100: "Autres" prend le reste de l arrondi', () => {
    // 6 parts egales: 4 x 17 = 68 en tete, "Autres" = 32 (et non 33 arrondi seul).
    const six = buildCategorySlices(
      [row('A', 10), row('B', 10), row('C', 10), row('D', 10), row('E', 10), row('F', 10)],
      'Autres',
    );
    expect(six.map((s) => s.percent)).toEqual([17, 17, 17, 17, 32]);
    expect(six.reduce((sum, s) => sum + s.percent, 0)).toBe(100);
    // Sans "Autres": la derniere tranche nommee prend le reste (33 + 33 + 34).
    const three = buildCategorySlices([row('A', 333), row('B', 333), row('C', 334)], 'Autres');
    expect(three.reduce((sum, s) => sum + s.percent, 0)).toBe(100);
  });

  it('quatre categories ou moins: pas de tranche "Autres"', () => {
    const slices = buildCategorySlices([row('A', 60), row('B', 40)], 'Autres');
    expect(slices.map((s) => s.name)).toEqual(['A', 'B']);
    expect(slices.some((s) => s.isOthers)).toBe(false);
  });

  it('total nul ou aucune ligne: aucune tranche (pas de division par zero)', () => {
    expect(buildCategorySlices([row('A', 0), row('B', 0)], 'Autres')).toEqual([]);
    expect(buildCategorySlices([], 'Autres')).toEqual([]);
    expect(buildCategorySlices(null, 'Autres')).toEqual([]);
  });
});

type Lookup = Parameters<typeof selectTopDishes>[1];
const item = (id: string, name: string, quantity: number, revenue: number | null = 100) => ({
  id,
  name,
  quantity,
  revenue,
});
const menuRow = (id: string, zone: string | null, image: string | null = null) => ({
  id,
  image_url: image,
  categories: zone === null ? null : { preparation_zone: zone },
});

describe('selectTopDishes', () => {
  const items = [
    item('d1', 'Filet', 23),
    item('b1', 'Biere', 22),
    item('d2', 'Magret', 21),
    item('k1', 'Salade', 20),
    item('both', 'Cafe gourmand', 19),
    item('d3', 'Fondant', 18),
    item('d4', 'Carpaccio', 17),
  ];
  const lookup: Lookup = new Map([
    ['d1', menuRow('d1', 'kitchen', 'filet.jpg')],
    ['b1', menuRow('b1', 'bar')],
    ['d2', menuRow('d2', 'kitchen')],
    ['k1', menuRow('k1', 'kitchen')],
    ['both', menuRow('both', 'both')],
    ['d3', menuRow('d3', 'kitchen')],
    ['d4', menuRow('d4', 'kitchen')],
  ]);

  it('retire les lignes de la zone bar, garde l ordre, garde les 5 premieres', () => {
    const dishes = selectTopDishes(items, lookup, 'restaurant');
    expect(dishes.map((d) => d.id)).toEqual(['d1', 'd2', 'k1', 'both', 'd3']);
    expect(dishes[0]).toMatchObject({ name: 'Filet', imageUrl: 'filet.jpg', quantity: 23 });
  });

  it('ne retire que le bar explicite: zone absente ou "both" reste', () => {
    const dishes = selectTopDishes(
      [item('x', 'Sans zone', 5), item('both', 'Mixte', 4)],
      new Map([
        ['x', menuRow('x', null)],
        ['both', menuRow('both', 'both')],
      ]),
      'restaurant',
    );
    expect(dishes.map((d) => d.id)).toEqual(['x', 'both']);
  });

  it('etablissement de type bar: aucun filtre de boisson', () => {
    const dishes = selectTopDishes(items, lookup, 'bar');
    expect(dishes.map((d) => d.id)).toEqual(['d1', 'b1', 'd2', 'k1', 'both']);
  });

  it('un montant masque par la base reste null (jamais un faux zero)', () => {
    const dishes = selectTopDishes([item('d1', 'Filet', 3, null)], new Map(), 'restaurant');
    expect(dishes[0].revenue).toBeNull();
  });

  it('une ligne dont la fiche est illisible est GARDEE avec le nom du rapport, sans image', () => {
    const dishes = selectTopDishes([item('gone', 'Plat supprime', 9)], new Map(), 'restaurant');
    expect(dishes).toEqual([
      { id: 'gone', name: 'Plat supprime', imageUrl: null, quantity: 9, revenue: 100 },
    ]);
  });
});

/** Faux client: enregistre les appels et rend ce qu'on lui donne. */
function fakeClient(opts: {
  category?: { data: unknown; error: { code?: string } | null };
  top?: { data: unknown; error: { code?: string } | null };
  menuRows?: unknown[];
  menuError?: boolean;
}) {
  const eq = vi.fn();
  const inFn = vi.fn();
  const rpc = vi.fn(async (name: string) =>
    name === 'get_category_breakdown'
      ? (opts.category ?? { data: [], error: null })
      : (opts.top ?? { data: [], error: null }),
  );
  const from = vi.fn(() => {
    const chain = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        eq(col, val);
        return chain;
      },
      in: async (col: string, vals: unknown[]) => {
        inFn(col, vals);
        return opts.menuError
          ? { data: null, error: { code: 'XX000' } }
          : { data: opts.menuRows ?? [], error: null };
      },
    };
    return chain;
  });
  return { client: { rpc, from } as unknown as SupabaseClient, rpc, from, eq, inFn };
}

const params = {
  tenantId: 'tenant-1',
  startIso: '2026-12-01T00:00:00.000Z',
  endIso: '2026-12-05T10:00:00.000Z',
  establishmentType: 'restaurant',
  othersLabel: 'Autres',
};

describe('fetchDashboardInsights', () => {
  it('ne demande que les sections voulues (aucun appel sans droit)', async () => {
    const { client, rpc, from } = fakeClient({});
    const res = await fetchDashboardInsights(client, {
      ...params,
      wantCategories: false,
      wantTopDishes: false,
    });
    expect(res).toEqual({ categories: null, topDishes: null });
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('plats: limite 50, lecture des fiches sous le tenant, boissons retirees', async () => {
    const { client, rpc, eq, inFn } = fakeClient({
      top: {
        data: [
          { item_id: 'b1', item_name: 'Biere', quantity_sold: 30, revenue: 900 },
          { item_id: 'd1', item_name: 'Filet', quantity_sold: 20, revenue: 2900 },
        ],
        error: null,
      },
      menuRows: [
        { id: 'b1', image_url: null, categories: { preparation_zone: 'bar' } },
        { id: 'd1', image_url: 'f.jpg', categories: { preparation_zone: 'kitchen' } },
      ],
    });
    const res = await fetchDashboardInsights(client, {
      ...params,
      wantCategories: false,
      wantTopDishes: true,
    });
    expect(rpc).toHaveBeenCalledWith('get_top_items', {
      p_tenant_id: 'tenant-1',
      p_start_date: params.startIso,
      p_end_date: params.endIso,
      p_limit: 50,
    });
    // Isolation: la lecture de la table est toujours bornee au restaurant.
    expect(eq).toHaveBeenCalledWith('tenant_id', 'tenant-1');
    expect(inFn).toHaveBeenCalledWith('id', ['b1', 'd1']);
    expect(res.topDishes).toEqual({
      status: 'ok',
      data: [{ id: 'd1', name: 'Filet', imageUrl: 'f.jpg', quantity: 20, revenue: 2900 }],
    });
  });

  it('42501 (droit refuse par la base) = forbidden, la carte sera cachee; jamais "locked"', async () => {
    const { client } = fakeClient({
      category: { data: null, error: { code: '42501' } },
      top: { data: null, error: { code: '42501' } },
    });
    const res = await fetchDashboardInsights(client, {
      ...params,
      wantCategories: true,
      wantTopDishes: true,
    });
    expect(res.categories).toEqual({ status: 'forbidden' });
    expect(res.topDishes).toEqual({ status: 'forbidden' });
  });

  it('une autre erreur = unavailable, et la fonction ne leve jamais', async () => {
    const { client } = fakeClient({
      category: { data: null, error: { code: '57014' } },
    });
    const res = await fetchDashboardInsights(client, {
      ...params,
      wantCategories: true,
      wantTopDishes: false,
    });
    expect(res.categories).toEqual({ status: 'unavailable' });

    const boom = {
      rpc: vi.fn(() => {
        throw new Error('network');
      }),
    } as unknown as SupabaseClient;
    const res2 = await fetchDashboardInsights(boom, {
      ...params,
      wantCategories: true,
      wantTopDishes: true,
    });
    expect(res2.categories).toEqual({ status: 'unavailable' });
    expect(res2.topDishes).toEqual({ status: 'unavailable' });
  });

  it('lecture des fiches en echec: les lignes du rapport sont gardees', async () => {
    const { client } = fakeClient({
      top: {
        data: [{ item_id: 'd1', item_name: 'Filet', quantity_sold: 2, revenue: 10 }],
        error: null,
      },
      menuError: true,
    });
    const res = await fetchDashboardInsights(client, {
      ...params,
      wantCategories: false,
      wantTopDishes: true,
    });
    expect(res.topDishes).toMatchObject({ status: 'ok' });
  });
});
