// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMySales } from '../useMySales';

// "Mes ventes / Aujourd'hui" suit la journee de SERVICE du restaurant, comme la
// liste des commandes du meme caissier (audit de regression M4) : a 01:00, un
// bar voit toute sa soiree, pas une heure d'encaissement.

const rpcs: Array<{ name: string; args: Record<string, unknown> }> = [];
const dayStart = vi.hoisted(() => ({ value: null as string | null }));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      if (name === 'get_restaurant_day_start') return { data: dayStart.value, error: null };
      return { data: [], error: null };
    }),
  }),
}));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  rpcs.length = 0;
  // 01:30 a Douala, le 15 mars.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-15T00:30:00.000Z'));
});
afterEach(() => vi.useRealTimers());

const startOfMySales = () => rpcs.find((r) => r.name === 'get_my_sales')?.args.p_start;

describe('useMySales - journee de service', () => {
  it('journee commencee la veille a 06:00 : "Aujourd hui" part de la, pas de minuit', async () => {
    dayStart.value = '2026-03-14T05:00:00+00:00';
    const { result } = renderHook(() => useMySales('t1', 'today', 'Africa/Douala'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcs.map((r) => r.name)).toEqual(['get_restaurant_day_start', 'get_my_sales']);
    expect(startOfMySales()).toBe('2026-03-14T05:00:00.000Z');
  });

  it('temoin : si la base ne rend pas la journee, minuit du restaurant', async () => {
    dayStart.value = null;
    const { result } = renderHook(() => useMySales('t1', 'today', 'Africa/Douala'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(startOfMySales()).toBe('2026-03-14T23:00:00.000Z');
  });
});
