import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createDataExportService } from '../data-export.service';

function fakeDb(pages: unknown[][]) {
  const calls: { table: string; eq: unknown[][] }[] = [];
  let page = 0;
  const from = vi.fn((table: string) => {
    const call = { table, eq: [] as unknown[][] };
    calls.push(call);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'is', 'order']) q[m] = vi.fn(() => q);
    q.eq = vi.fn((...args: unknown[]) => {
      call.eq.push(args);
      return q;
    });
    q.range = vi.fn(async () => ({ data: pages[page++] ?? [], error: null }));
    return q;
  });
  return { client: { from } as unknown as SupabaseClient, calls };
}

describe('createDataExportService', () => {
  it('commandes: filtre par restaurant, montants mineurs convertis, cellules protegees', async () => {
    const { client, calls } = fakeDb([
      [
        {
          order_number: '=CMD-1',
          created_at: '2026-12-01T10:00:00Z',
          status: 'delivered',
          payment_status: 'paid',
          payment_method: 'cash',
          subtotal: 5000,
          tip_amount: null,
          total: 5000,
        },
      ],
    ]);
    const csv = await createDataExportService(client).exportCsv('t1', 'orders', 'XOF');
    expect(calls[0]).toEqual({ table: 'orders', eq: [['tenant_id', 't1']] });
    const lines = csv.replace('﻿', '').split('\n');
    expect(lines[0]).toContain('"Total (XOF)"');
    expect(lines[1]).toBe(
      `"'=CMD-1","2026-12-01T10:00:00Z","delivered","paid","cash","5000","0","5000"`,
    );
  });

  it('euros: les centimes deviennent des euros', async () => {
    const { client } = fakeDb([
      [
        {
          order_number: 'A',
          created_at: 'x',
          status: 's',
          payment_status: null,
          payment_method: null,
          subtotal: 1250,
          tip_amount: 50,
          total: 1300,
        },
      ],
    ]);
    const csv = await createDataExportService(client).exportCsv('t1', 'orders', 'EUR');
    expect(csv).toContain('"12.5","0.5","13"');
  });

  it('carte: prix en unites majeures, plats supprimes exclus par la requete', async () => {
    const { client, calls } = fakeDb([
      [
        {
          name: 'Poulet',
          description: null,
          price: 3500,
          is_available: true,
          category: { name: 'Plats' },
        },
      ],
    ]);
    const csv = await createDataExportService(client).exportCsv('t2', 'menu', 'XAF');
    expect(calls[0].eq).toEqual([['tenant_id', 't2']]);
    expect(csv).toContain('"Poulet","Plats","","3500","oui"');
  });

  it('lit page apres page tant qu une page est pleine', async () => {
    const full = Array.from({ length: 1000 }, () => ({
      name: 'x',
      description: null,
      price: 1,
      is_available: false,
      category: null,
    }));
    const { client, calls } = fakeDb([full, full.slice(0, 3)]);
    const csv = await createDataExportService(client).exportCsv('t3', 'menu', 'XAF');
    expect(calls).toHaveLength(2);
    expect(csv.split('\n')).toHaveLength(1004);
  });

  it('erreur de lecture: ServiceError INTERNAL', async () => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'order']) q[m] = () => q;
    q.range = async () => ({ data: null, error: { message: 'panne' } });
    const client = { from: () => q } as unknown as SupabaseClient;
    await expect(
      createDataExportService(client).exportCsv('t', 'orders', 'XOF'),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});
