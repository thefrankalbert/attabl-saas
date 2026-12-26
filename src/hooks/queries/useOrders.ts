'use client';

import { parseLineModifiers } from '@/lib/utils/order-line-display';
import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { Order, ItemStatus, Course } from '@/types/admin.types';
import { cashierWindowFilter } from '@/lib/orders/cashier-window';

/**
 * Fetch orders for a tenant, with optional status filter.
 * Includes order_items joined. Ordered by created_at desc, limited to 200.
 */
export function useOrders(
  tenantId: string,
  statusFilter?: string,
  page = 0,
  pageSize = 50,
  /**
   * Debut de la journee de service, pour un poste de caisse sans
   * `reports.money` (lot 2). Absent : aucun filtre de date (historique entier,
   * ou ce que la politique laisse au membre).
   */
  cashierSince?: string,
) {
  return useQuery<Order[]>({
    queryKey: ['orders', tenantId, statusFilter, page, pageSize, cashierSince],
    queryFn: async () => {
      const supabase = createClient();
      let query = supabase
        .from('orders')
        .select(
          '*, order_items(id, quantity, price_at_order, item_name, menu_item_id, customer_notes, item_status, course, modifiers), server:admin_users!orders_server_id_fkey(id, full_name)',
        )
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      if (statusFilter && statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }
      // ponytail: la borne est celle du chargement de la page ; apres l'heure de
      // bascule, la liste garde la veille jusqu'au prochain chargement (la
      // politique de la base, elle, suit l'heure).
      const cashierWindow = cashierSince ? cashierWindowFilter(cashierSince) : null;
      if (cashierWindow) query = query.or(cashierWindow);

      const { data, error } = await query;
      if (error) throw error;

      // Transform order_items → items to match Order type
      return ((data || []) as Array<Record<string, unknown>>).map((order) => ({
        // Supabase join type gap
        ...(order as unknown as Order),
        items: ((order.order_items as Array<Record<string, unknown>>) || []).map((oi) => ({
          id: oi.id as string,
          name: (oi.item_name as string) || 'Unknown',
          quantity: (oi.quantity as number) || 0,
          price: (oi.price_at_order as number) || 0,
          menu_item_id: oi.menu_item_id as string | undefined,
          customer_notes: oi.customer_notes as string | undefined,
          item_status: oi.item_status as ItemStatus | undefined,
          course: oi.course as Course | undefined,
          modifiers: parseLineModifiers(oi.modifiers),
        })),
      }));
    },
    enabled: !!tenantId,
    staleTime: 0,
    refetchInterval: 15_000,
  });
}
