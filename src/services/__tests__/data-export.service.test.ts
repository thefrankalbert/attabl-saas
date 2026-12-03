import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createDataExportService, toCsv } from '../data-export.service';

/** Client minimal: chaque from() rend une chaine qui memorise les eq() et rend `rows` a range(). */
function mockSupabase(tables: Record<string, unknown[]>) {
  const eqCalls: Array<[string, string, unknown]> = [];
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'is', 'order']) chain[m] = vi.fn(() => chain);
    chain.eq = vi.fn((col: string, val: unknown) => {
      eqCalls.push([table, col, val]);
      return chain;
    });
    chain.maybeSingle = vi.fn(async () => ({ data: { currency: 'XOF' }, error: null }));
    chain.range = vi.fn(async () => ({ data: tables[table] ?? [], error: null }));
    return chain;
  });
  return { client: { from } as unknown as SupabaseClient, eqCalls };
}

describe('toCsv', () => {
  it('echappe virgules, guillemets et retours a la ligne', () => {
    const csv = toCsv(['a'], [['x,y'], ['dit "oui"'], ['l1\nl2']]);
    expect(csv).toContain('"x,y"');
    expect(csv).toContain('"dit ""oui"""');
    expect(csv).toContain('"l1\nl2"');
  });

  it('neutralise une formule Excel, mais pas un nombre negatif', () => {
    const csv = toCsv(['a', 'b'], [['=1+1', -5]]);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain(',-5');
  });

  it('temoin negatif: un texte ordinaire reste intact', () => {
    expect(toCsv(['a'], [['Poulet braise']])).toContain('\r\nPoulet braise\r\n');
  });
});

describe('createDataExportService', () => {
  it('menuCsv filtre par tenant_id et rend le plat avec sa categorie', async () => {
    const { client, eqCalls } = mockSupabase({
      menu_items: [
        {
          name: 'Poulet',
          name_en: null,
          description: null,
          price: 3500,
          is_available: true,
          categories: { name: 'Plats' },
        },
      ],
    });
    const csv = await createDataExportService(client).menuCsv('tenant-1');
    expect(csv).toContain('Plats,Poulet,,,3500,oui');
    expect(eqCalls).toContainEqual(['menu_items', 'tenant_id', 'tenant-1']);
  });

  it('ordersCsv filtre par tenant_id et rend les montants en unites majeures', async () => {
    const { client, eqCalls } = mockSupabase({
      orders: [
        {
          order_number: 'A-1',
          created_at: '2026-12-01T10:00:00Z',
          status: 'completed',
          service_type: 'dine_in',
          table_number: '4',
          customer_name: null,
          customer_phone: null,
          subtotal: 5000,
          discount_amount: 0,
          tax_amount: null,
          service_charge_amount: 0,
          tip_amount: 0,
          total: 5000,
          payment_method: 'orange_money',
          payment_status: 'paid',
          paid_at: null,
        },
      ],
    });
    const csv = await createDataExportService(client).ordersCsv('tenant-1');
    expect(csv).toContain(
      'A-1,2026-12-01T10:00:00Z,completed,dine_in,4,,,5000,0,,0,0,5000,orange_money,paid,',
    );
    expect(eqCalls).toContainEqual(['orders', 'tenant_id', 'tenant-1']);
  });
});
