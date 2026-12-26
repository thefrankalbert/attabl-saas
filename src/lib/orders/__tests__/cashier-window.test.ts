// @vitest-environment happy-dom
import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cashierWindowFilter } from '../cashier-window';
import { useOrders } from '@/hooks/queries/useOrders';

const orCalls: string[] = [];
const selectCalls: string[] = [];
let lignes: unknown[] = [];

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => {
      const c: Record<string, unknown> = {};
      c.select = vi.fn((colonnes: string) => {
        selectCalls.push(colonnes);
        return c;
      });
      for (const m of ['eq', 'order', 'range']) c[m] = vi.fn(() => c);
      c.or = vi.fn((filter: string) => {
        orCalls.push(filter);
        return c;
      });
      c.then = (ok: (v: { data: unknown[]; error: null }) => unknown) =>
        ok({ data: lignes, error: null });
      return c;
    },
  }),
}));

function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client: new QueryClient() }, children);
}

beforeEach(() => {
  orCalls.length = 0;
  selectCalls.length = 0;
  lignes = [];
});

describe('cashierWindowFilter', () => {
  const INSTANT = '2026-11-28T06:00:00.000Z';

  it('porte les quatre branches avec l instant ISO', () => {
    const filter = cashierWindowFilter(INSTANT);
    expect(filter).not.toBeNull();
    const parts = (filter as string).split(',');
    expect(parts).toContain(`created_at.gte.${INSTANT}`);
    expect(parts).toContain(`paid_at.gte.${INSTANT}`);
    expect(parts).toContain(`caisse_at.gte.${INSTANT}`);
    expect(filter).toContain(
      'and(or(payment_status.is.null,payment_status.in.(pending,partial)),status.neq.cancelled)',
    );
  });

  it('un instant non UTC est ramene a l ISO UTC (aucun caractere reserve dans le filtre)', () => {
    const filter = cashierWindowFilter('2026-11-28T07:00:00+01:00') as string;
    expect(filter).toContain('created_at.gte.2026-11-28T06:00:00.000Z');
    expect(filter).not.toContain('+01:00');
  });

  it('date invalide ou vide : null (aucun filtre invente)', () => {
    expect(cashierWindowFilter('pas une date')).toBeNull();
    expect(cashierWindowFilter('')).toBeNull();
  });
});

describe('useOrders - cashierSince', () => {
  it('avec cashierSince : .or(filtre) est appele avec le filtre de la fenetre', async () => {
    const since = '2026-11-28T06:00:00.000Z';
    const { result } = renderHook(() => useOrders('t1', undefined, 0, 50, since), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(orCalls).toEqual([cashierWindowFilter(since)]);
  });

  it('temoin, sans cashierSince : .or n est jamais appele', async () => {
    const { result } = renderHook(() => useOrders('t1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(orCalls).toEqual([]);
  });

  it('cashierSince invalide : aucun .or non plus', async () => {
    const { result } = renderHook(() => useOrders('t1', undefined, 0, 50, 'nope'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(orCalls).toEqual([]);
  });
});

describe('useOrders - options payantes', () => {
  it('la liste demande et rend les options de chaque ligne', async () => {
    const modifiers = [{ name: 'Alloco', price: 500 }];
    lignes = [{ id: 'o1', order_items: [{ id: 'l1', price_at_order: 2000, modifiers }] }];
    const { result } = renderHook(() => useOrders('t1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(selectCalls[0]).toMatch(/order_items\([^)]*\bmodifiers\b/);
    expect(result.current.data?.[0]?.items?.[0]?.modifiers).toEqual(modifiers);
  });
});
