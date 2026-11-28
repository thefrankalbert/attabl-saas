import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchKitchenOrders } from '../fetch-kitchen-orders';

type Row = Record<string, unknown>;
interface Query {
  table: string;
  in: Array<[string, unknown[]]>;
}

/** Faux client: une table = un tableau de lignes, chaque requete est enregistree. */
function fakeSupabase(tables: Record<string, { rows: Row[]; error?: { message: string } }>): {
  client: SupabaseClient;
  queries: Query[];
} {
  const queries: Query[] = [];
  const client = {
    from(table: string) {
      const q: Query = { table, in: [] };
      queries.push(q);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'gte', 'order']) b[m] = () => b;
      b.in = (col: string, vals: unknown[]) => {
        q.in.push([col, vals]);
        return b;
      };
      b.then = (ok: (v: unknown) => unknown) => {
        const t = tables[table] ?? { rows: [] };
        // Une requete d'articles ne rend que les lignes de ses identifiants.
        const ids = q.in.find(([c]) => c === 'order_id')?.[1];
        const rows = ids ? t.rows.filter((r) => ids.includes(r.order_id)) : t.rows;
        return ok({ data: t.error ? null : rows, error: t.error ?? null });
      };
      return b;
    },
  } as unknown as SupabaseClient;
  return { client, queries };
}

const PARAMS = {
  tenantId: 't1',
  statuses: ['pending'],
  since: '2026-11-28T00:00:00.000Z',
  ascending: true,
  barDisplayEnabled: false,
  zoneFilter: 'all' as const,
};

const order = (id: string): Row => ({
  id,
  tenant_id: 't1',
  status: 'pending',
  table_number: '4',
  created_at: '2026-11-28T10:00:00Z',
  server_id: 's1',
  server_name: 'Awa',
});

describe('fetchKitchenOrders', () => {
  it('ne lit que les deux vues de cuisine, jamais orders ni order_items', async () => {
    const { client, queries } = fakeSupabase({
      kitchen_orders: { rows: [order('k1')] },
      kitchen_order_items: { rows: [{ id: 'i1', order_id: 'k1', item_name: 'Riz', quantity: 2 }] },
    });
    const result = await fetchKitchenOrders(client, PARAMS);
    const tables = queries.map((q) => q.table);
    expect(tables).toEqual(['kitchen_orders', 'kitchen_order_items']);
    expect(tables).not.toContain('orders');
    expect(tables).not.toContain('order_items');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('k1');
    expect(result[0].server).toEqual({ id: 's1', full_name: 'Awa' });
  });

  it('aucun montant: ni price sur l article, ni autre cle que name sur un modificateur', async () => {
    const { client } = fakeSupabase({
      kitchen_orders: { rows: [order('k1')] },
      kitchen_order_items: {
        rows: [
          {
            id: 'i1',
            order_id: 'k1',
            item_name: 'Riz',
            quantity: 1,
            price: 1500,
            modifiers: [{ name: 'Sans piment', price: 200 }],
          },
        ],
      },
    });
    const [res] = await fetchKitchenOrders(client, PARAMS);
    const item = res.items?.[0] as unknown as Row;
    expect('price' in item).toBe(false);
    expect(item.modifiers).toEqual([{ name: 'Sans piment' }]);
    // Temoin: l'article lu est bien celui qui portait un prix en entree.
    expect(item.name).toBe('Riz');
  });

  it('filtre de zone: appliquee seulement quand l affichage bar est actif', async () => {
    const zoneFilters = async (barDisplayEnabled: boolean, zoneFilter: 'kitchen' | 'bar') => {
      const { client, queries } = fakeSupabase({ kitchen_orders: { rows: [] } });
      await fetchKitchenOrders(client, { ...PARAMS, barDisplayEnabled, zoneFilter });
      return queries[0].in.filter(([c]) => c === 'preparation_zone');
    };
    expect(await zoneFilters(false, 'bar')).toEqual([]);
    expect(await zoneFilters(true, 'bar')).toEqual([['preparation_zone', ['bar', 'mixed']]]);
    expect(await zoneFilters(true, 'kitchen')).toEqual([
      ['preparation_zone', ['kitchen', 'mixed']],
    ]);
  });

  it('plus de 80 commandes: plusieurs requetes d articles, aucun article perdu', async () => {
    const orders = Array.from({ length: 170 }, (_, i) => order(`k${i}`));
    const items = orders.map((o, i) => ({ id: `i${i}`, order_id: o.id, item_name: 'x' }));
    const { client, queries } = fakeSupabase({
      kitchen_orders: { rows: orders },
      kitchen_order_items: { rows: items },
    });
    const result = await fetchKitchenOrders(client, PARAMS);
    const itemQueries = queries.filter((q) => q.table === 'kitchen_order_items');
    expect(itemQueries).toHaveLength(3);
    expect(itemQueries.every((q) => (q.in[0][1] as unknown[]).length <= 80)).toBe(true);
    expect(result.every((o) => o.items?.length === 1)).toBe(true);
  });

  it('80 commandes ou moins: une seule requete d articles (temoin)', async () => {
    const orders = Array.from({ length: 80 }, (_, i) => order(`k${i}`));
    const { client, queries } = fakeSupabase({ kitchen_orders: { rows: orders } });
    await fetchKitchenOrders(client, PARAMS);
    expect(queries.filter((q) => q.table === 'kitchen_order_items')).toHaveLength(1);
  });

  it('aucune commande: pas de requete d articles', async () => {
    const { client, queries } = fakeSupabase({ kitchen_orders: { rows: [] } });
    expect(await fetchKitchenOrders(client, PARAMS)).toEqual([]);
    expect(queries.map((q) => q.table)).toEqual(['kitchen_orders']);
  });

  it('une erreur sur les articles est levee, pas avalee', async () => {
    const { client } = fakeSupabase({
      kitchen_orders: { rows: [order('k1')] },
      kitchen_order_items: { rows: [], error: { message: 'items down' } },
    });
    await expect(fetchKitchenOrders(client, PARAMS)).rejects.toMatchObject({
      message: 'items down',
    });
  });

  it('une erreur sur les commandes est levee aussi', async () => {
    const { client } = fakeSupabase({ kitchen_orders: { rows: [], error: { message: 'down' } } });
    await expect(fetchKitchenOrders(client, PARAMS)).rejects.toMatchObject({ message: 'down' });
  });
});
