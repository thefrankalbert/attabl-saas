// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAdvancedReports } from '../useAdvancedReports';

// Lot 2 : sans `reports.money`, seules les deux fonctions de CARTE sont appelees.

const rpcNames: string[] = [];

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: vi.fn(async (name: string) => {
      rpcNames.push(name);
      if (name === 'get_dish_margins') {
        return {
          data: [
            {
              item_id: 'a',
              item_name: 'Poulet',
              quantity_sold: 3,
              revenue: null,
              has_recipe: true,
              cost_complete: true,
              unit_cost: null,
              food_cost_pct: 26.2,
              margin_pct: 73.8,
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    }),
  }),
}));

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  rpcNames.length = 0;
});

describe('useAdvancedReports - rapports de la carte sans reports.money', () => {
  it('withMoney faux : seuls get_dish_margins et get_stock_losses_report sont appeles', async () => {
    const { result } = renderHook(
      () => useAdvancedReports('t1', '7d', 'Africa/Ouagadougou', false),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // L'horloge du restaurant (journee de service) et les deux fonctions de carte.
    expect([...rpcNames].sort()).toEqual([
      'get_dish_margins',
      'get_restaurant_day_start',
      'get_stock_losses_report',
    ]);
    expect(rpcNames).not.toContain('get_sales_heatmap');
    expect(rpcNames).not.toContain('get_payment_method_report');
    const data = result.current.data!;
    expect(data.heatmap).toEqual([]);
    expect(data.methods).toEqual([]);
    expect(data.margins[0]).toMatchObject({ foodCostPct: 26.2, marginPct: 73.8 });
  });

  it('temoin, withMoney vrai : les rapports d argent sont aussi appeles', async () => {
    const { result } = renderHook(
      () => useAdvancedReports('t1', '7d', 'Africa/Ouagadougou', true),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcNames).toContain('get_dish_margins');
    expect(rpcNames).toContain('get_stock_losses_report');
    expect(rpcNames.length).toBeGreaterThan(3);
    expect(rpcNames).toContain('get_sales_heatmap');
  });
});
