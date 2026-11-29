import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const mockInfo = vi.fn();
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: (...a: unknown[]) => mockInfo(...a) },
}));

import { resolveKitchenTarget } from '../kitchen-target';

const TENANT_ID = '22222222-2222-4222-a222-222222222222';
const ORDER_ID = '33333333-3333-4333-a333-333333333333';
const KITCHEN_ID = '55555555-5555-4555-a555-555555555555';

function fakeAdmin(result: { data: unknown; error: unknown }) {
  const calls: { table: string; select: string; eq: unknown[][]; or: string[] } = {
    table: '',
    select: '',
    eq: [],
    or: [],
  };
  const chain: Record<string, unknown> = {};
  chain.select = vi.fn((cols: string) => {
    calls.select = cols;
    return chain;
  });
  chain.eq = vi.fn((...args: unknown[]) => {
    calls.eq.push(args);
    return chain;
  });
  chain.or = vi.fn((filter: string) => {
    calls.or.push(filter);
    return chain;
  });
  chain.limit = vi.fn(() => chain);
  chain.maybeSingle = vi.fn().mockResolvedValue(result);
  const admin = {
    from: vi.fn((table: string) => {
      calls.table = table;
      return chain;
    }),
  } as unknown as SupabaseClient;
  return { admin, calls };
}

const ROW = { data: { id: ORDER_ID, kitchen_id: KITCHEN_ID }, error: null };

beforeEach(() => vi.clearAllMocks());

describe('resolveKitchenTarget', () => {
  it('identifiant de cuisine recu: ecriture par les vues, sans trace, meme sans orders.take', async () => {
    for (const canWrite of [true, false]) {
      const { admin } = fakeAdmin(ROW);
      const target = await resolveKitchenTarget(admin, TENANT_ID, KITCHEN_ID, canWrite);
      expect(target).toEqual({ orderId: ORDER_ID, kitchenId: KITCHEN_ID, viaViews: true });
    }
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('orders.id recu d un membre qui ecrit la table: chemin d avant, sans trace', async () => {
    const { admin } = fakeAdmin(ROW);
    const target = await resolveKitchenTarget(admin, TENANT_ID, ORDER_ID, true);
    expect(target).toEqual({ orderId: ORDER_ID, kitchenId: KITCHEN_ID, viaViews: false });
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('orders.id recu d un membre qui ne l ecrit pas: traduit vers la vue et journalise', async () => {
    const { admin } = fakeAdmin(ROW);
    const target = await resolveKitchenTarget(admin, TENANT_ID, ORDER_ID, false);
    expect(target).toEqual({ orderId: ORDER_ID, kitchenId: KITCHEN_ID, viaViews: true });
    expect(mockInfo).toHaveBeenCalledTimes(1);
    expect(mockInfo).toHaveBeenCalledWith('cuisine_ecriture_par_vue_depuis_orders_id', {
      tenantId: TENANT_ID,
    });
  });

  it('commande inconnue: null', async () => {
    const { admin } = fakeAdmin({ data: null, error: null });
    expect(await resolveKitchenTarget(admin, TENANT_ID, ORDER_ID, true)).toBeNull();
    expect(mockInfo).not.toHaveBeenCalled();
  });

  it('erreur de lecture: null, meme si une ligne accompagne l erreur', async () => {
    const { admin } = fakeAdmin({ data: ROW.data, error: { message: 'boom' } });
    expect(await resolveKitchenTarget(admin, TENANT_ID, ORDER_ID, true)).toBeNull();
  });

  it('la lecture est bornee au restaurant et cherche par id OU identifiant de cuisine', async () => {
    const { admin, calls } = fakeAdmin(ROW);
    await resolveKitchenTarget(admin, TENANT_ID, KITCHEN_ID, false);
    expect(calls.table).toBe('orders');
    expect(calls.select).toBe('id, kitchen_id');
    expect(calls.eq).toContainEqual(['tenant_id', TENANT_ID]);
    expect(calls.or).toEqual([`id.eq.${KITCHEN_ID},kitchen_id.eq.${KITCHEN_ID}`]);
  });
});
