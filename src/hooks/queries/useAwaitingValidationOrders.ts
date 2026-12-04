'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { Order } from '@/types/admin.types';

/**
 * D5 (audit 2026-12-03): QR orders still waiting for a waiter, whatever page of
 * the list is shown. Dedicated query on the partial index
 * idx_orders_tenant_a_valider (awaiting_validation), never the current page.
 * The key starts with ['orders', tenantId]: the list's realtime invalidation
 * refreshes it too.
 */
export function useAwaitingValidationOrders(tenantId: string) {
  return useQuery<Order[]>({
    queryKey: ['orders', tenantId, 'awaiting-validation'],
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('orders')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('awaiting_validation', true)
        .neq('status', 'cancelled')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return ((data ?? []) as Order[]).map((order) => ({ ...order, items: order.items ?? [] }));
    },
    enabled: !!tenantId,
    staleTime: 0,
    refetchInterval: 15_000,
  });
}
