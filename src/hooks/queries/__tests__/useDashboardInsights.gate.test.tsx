// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Aucun appel a la base sans le droit: les syntheses (categories, plats) exigent
// `reports.money` (et `reports.menu` pour les plats), et le plan doit les ouvrir.

const rpc = vi.fn();
const from = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc, from }) }));
vi.mock('@/lib/service-day', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/service-day')>()),
  fetchServiceDayOffsetMs: vi.fn(async () => 0),
}));

import { useDashboardInsights, type UseDashboardInsightsParams } from '../useDashboardInsights';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const base: UseDashboardInsightsParams = {
  tenantId: 't1',
  timeZone: 'Africa/Douala',
  range: 'today',
  level: 'L1',
  canViewRevenue: true,
  wantCategories: true,
  wantTopDishes: true,
  establishmentType: 'restaurant',
  locale: 'fr-FR',
  othersLabel: 'Autres',
};

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: [], error: null });
  from.mockReset().mockReturnValue({
    select: () => ({ eq: () => ({ in: async () => ({ data: [], error: null }) }) }),
  });
});

describe('useDashboardInsights: garde de droits', () => {
  it('sans aucune section demandee (pas de reports.money, ou plan verrouille): zero appel', async () => {
    const { result } = renderHook(
      () =>
        useDashboardInsights({
          ...base,
          level: 'L1c',
          canViewRevenue: false,
          wantCategories: false,
          wantTopDishes: false,
        }),
      { wrapper },
    );
    // Laisse a TanStack le temps de lancer une requete s'il en avait l'intention.
    await new Promise((r) => setTimeout(r, 30));
    expect(result.current.fetchStatus).toBe('idle');
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('avec reports.money seul: la repartition est lue, pas les plats', async () => {
    const { result } = renderHook(() => useDashboardInsights({ ...base, wantTopDishes: false }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['get_category_breakdown']);
    expect(result.current.data?.topDishes).toBeNull();
  });

  it('temoin: les deux sections demandees, les deux fonctions sont appelees, fin INCLUSE', async () => {
    const { result } = renderHook(() => useDashboardInsights(base), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc.mock.calls.map((c) => c[0]).sort()).toEqual([
      'get_category_breakdown',
      'get_top_items',
    ]);
    const args = rpc.mock.calls[0][1] as { p_start_date: string; p_end_date: string };
    expect(new Date(args.p_end_date).getTime()).toBeGreaterThan(
      new Date(args.p_start_date).getTime(),
    );
  });
});
