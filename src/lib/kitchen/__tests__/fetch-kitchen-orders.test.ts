import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchKitchenOrders, kitchenActiveSince } from '../fetch-kitchen-orders';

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

  it('plus de 40 commandes: plusieurs requetes d articles, aucun article perdu', async () => {
    const orders = Array.from({ length: 90 }, (_, i) => order(`k${i}`));
    const items = orders.map((o, i) => ({ id: `i${i}`, order_id: o.id, item_name: 'x' }));
    const { client, queries } = fakeSupabase({
      kitchen_orders: { rows: orders },
      kitchen_order_items: { rows: items },
    });
    const result = await fetchKitchenOrders(client, PARAMS);
    const itemQueries = queries.filter((q) => q.table === 'kitchen_order_items');
    expect(itemQueries).toHaveLength(3);
    expect(itemQueries.every((q) => (q.in[0][1] as unknown[]).length <= 40)).toBe(true);
    expect(result.every((o) => o.items?.length === 1)).toBe(true);
  });

  it('40 commandes ou moins: une seule requete d articles (temoin)', async () => {
    const orders = Array.from({ length: 40 }, (_, i) => order(`k${i}`));
    const { client, queries } = fakeSupabase({ kitchen_orders: { rows: orders } });
    await fetchKitchenOrders(client, PARAMS);
    expect(queries.filter((q) => q.table === 'kitchen_order_items')).toHaveLength(1);
  });

  it('une reponse d articles au plafond de 1 000 lignes est une reponse tronquee: erreur, pas des tickets incomplets', async () => {
    // 2 commandes de 500 lignes : la reponse atteint le plafond de l'API.
    const orders = [order('k1'), order('k2')];
    const items = Array.from({ length: 1000 }, (_, i) => ({
      id: `i${i}`,
      order_id: i < 500 ? 'k1' : 'k2',
      item_name: 'x',
    }));
    const { client } = fakeSupabase({
      kitchen_orders: { rows: orders },
      kitchen_order_items: { rows: items },
    });
    await expect(fetchKitchenOrders(client, PARAMS)).rejects.toThrow(/tronquée/);
  });

  it('temoin: 999 lignes d articles passent, toutes rendues', async () => {
    const orders = [order('k1'), order('k2')];
    const items = Array.from({ length: 999 }, (_, i) => ({
      id: `i${i}`,
      order_id: i < 500 ? 'k1' : 'k2',
      item_name: 'x',
    }));
    const { client } = fakeSupabase({
      kitchen_orders: { rows: orders },
      kitchen_order_items: { rows: items },
    });
    const result = await fetchKitchenOrders(client, PARAMS);
    expect(result.reduce((n, o) => n + (o.items?.length ?? 0), 0)).toBe(999);
  });

  it('l adresse de livraison est lue dans la vue et rendue (ticket de cuisine)', async () => {
    const { client } = fakeSupabase({
      kitchen_orders: {
        rows: [{ ...order('k1'), delivery_address: 'Rue 12, porte 4' }, order('k2')],
      },
    });
    const result = await fetchKitchenOrders(client, PARAMS);
    expect(result[0].delivery_address).toBe('Rue 12, porte 4');
    // Temoin : sans adresse, le champ est absent (pas une chaine vide).
    expect(result[1].delivery_address).toBeUndefined();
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

describe('kitchenActiveSince', () => {
  it('24 heures glissantes avant l instant donne, jamais une heure fixe', () => {
    // 00:10 : un ticket de 23:50 la veille est dans la fenetre (minuit le coupait).
    const since = kitchenActiveSince(new Date('2026-11-29T00:10:00Z'));
    expect(since).toBe('2026-11-28T00:10:00.000Z');
    expect(new Date('2026-11-28T23:50:00Z').toISOString() >= since).toBe(true);
    // Temoin : un ticket de plus de 24 heures est hors de la fenetre.
    expect(new Date('2026-11-27T23:50:00Z').toISOString() >= since).toBe(false);
  });
});
