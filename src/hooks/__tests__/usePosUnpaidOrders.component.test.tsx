// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; head: boolean; filters: string[] }>,
}));

vi.mock('@/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: () => {} }));
vi.mock('@/lib/supabase/client', () => {
  const from = (table: string) => {
    const call = { table, head: false, filters: [] as string[] };
    h.calls.push(call);
    const answer = () => {
      if (table === 'payments') {
        return {
          data: [
            { order_id: 'acompte', amount: 3000, status: 'completed' },
            { order_id: 'acompte', amount: 1000, status: 'refunded' },
          ],
          error: null,
        };
      }
      if (call.head) return { count: 4, error: null };
      return {
        data: [{ id: 'acompte', payment_status: 'partial', total: 5000, order_items: [] }],
        error: null,
      };
    };
    const chain: Record<string, unknown> = {
      select: (_: string, options?: { head?: boolean }) => {
        call.head = options?.head === true;
        return chain;
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
    };
    for (const name of ['eq', 'in', 'is', 'neq', 'gte', 'lt', 'order', 'limit']) {
      chain[name] = (column: string) => {
        call.filters.push(`${name}:${column}`);
        return chain;
      };
    }
    return chain;
  };
  return { createClient: () => ({ from }) };
});

import { usePosUnpaidOrders } from '../usePosUnpaidOrders';

describe('usePosUnpaidOrders', () => {
  beforeEach(() => {
    h.calls.length = 0;
  });

  it('un acompte rendu en partie reste a encaisser, avec son solde exact', async () => {
    const { result } = renderHook(() => usePosUnpaidOrders('t1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.unpaidOrders).toHaveLength(1);
    expect(result.current.unpaidOrders[0]).toMatchObject({ amount_due: 3000, has_refund: true });
    expect(result.current.recentCount).toBe(1);
    expect(result.current.olderCount).toBe(4);
    expect(h.calls.every((call) => call.filters.includes('eq:tenant_id'))).toBe(true);
  });

  it('notes anciennes : la liste bascule avant la limite de 7 jours', async () => {
    const { result } = renderHook(() => usePosUnpaidOrders('t1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const list = () => h.calls.filter((call) => call.table === 'orders' && !call.head).at(-1);
    expect(list()?.filters).toContain('gte:created_at');
    const refreshBefore = result.current.refresh;
    act(() => result.current.showOlder(true));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.older).toBe(true);
    expect(list()?.filters).toContain('lt:created_at');
    expect(list()?.filters).not.toContain('gte:created_at');
    expect(list()?.filters).toContain('is:house_account_id');

    // Un rafraichissement garde avant la bascule relit la portee du moment.
    await act(() => refreshBefore());
    expect(list()?.filters).toContain('lt:created_at');
  });
});
