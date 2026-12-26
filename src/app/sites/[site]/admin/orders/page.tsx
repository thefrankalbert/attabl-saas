import { parseLineModifiers } from '@/lib/utils/order-line-display';
import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import OrdersClient from '@/components/admin/OrdersClient';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { logger } from '@/lib/logger';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { ORDERS_VIEW } from '@/lib/admin-roles';
import { moneyReadLevel } from '@/lib/auth/money-read-level';
import { cashierWindowFilter } from '@/lib/orders/cashier-window';
import { resolveTenantTimezone } from '@/lib/timezones';
import {
  paginationQuerySchema,
  toSupabaseRange,
  type ServerListPagination,
} from '@/lib/pagination';
import type { Order, ItemStatus, Course } from '@/types/admin.types';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navOrders');
}

export const dynamic = 'force-dynamic';

const ORDERS_PAGE_SIZE = 50;

export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ page?: string; pageSize?: string }>;
}) {
  const { site } = await params;
  // Le proxy garde deja /orders, sauf sur un domaine personnalise: la page
  // porte donc sa propre garde, comme toutes les autres pages admin.
  const { levels } = await requireAdminPermission(site, ORDERS_VIEW);
  const sp = await searchParams;
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);

  if (!tenant) {
    return <TenantNotFound />;
  }

  const { page, pageSize } = paginationQuerySchema.parse({
    page: sp.page,
    pageSize: sp.pageSize ?? String(ORDERS_PAGE_SIZE),
  });
  const { from, to } = toSupabaseRange(page, pageSize);

  const supabase = await createClient();

  const orderSelect =
    '*, order_items(id, quantity, price_at_order, item_name, menu_item_id, customer_notes, item_status, course, modifiers), server:admin_users!orders_server_id_fkey(id, full_name)';

  // Lot 2 des roles : un poste de caisse sans `reports.money` lit la journee de
  // service et les notes non soldees. La liste porte ce filtre elle-meme (borne
  // lue en base), pour que la requete suive les index au lieu de lire tout
  // l'historique ; la politique reste le filet. Voir cashier-window.ts.
  let cashierSince: string | undefined;
  if (moneyReadLevel(levels) === 'L1c') {
    const { data: serviceDayStart } = await supabase.rpc('get_service_day_start', {
      p_tenant_id: tenant.id,
    });
    if (typeof serviceDayStart === 'string') cashierSince = serviceDayStart;
  }
  const cashierWindow = cashierSince ? cashierWindowFilter(cashierSince) : null;

  const baseQuery = supabase
    .from('orders')
    .select(orderSelect, { count: 'exact' })
    .eq('tenant_id', tenant.id);
  const {
    data: initialOrders,
    error: queryError,
    count,
  } = await (cashierWindow ? baseQuery.or(cashierWindow) : baseQuery)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (queryError) {
    logger.error('Orders page: failed to fetch orders', {
      error: queryError.message,
      tenantId: tenant.id,
    });
  }

  const orders = initialOrders;

  // Transform order_items → items to match Order type
  const transformedOrders: Order[] = ((orders || []) as Array<Record<string, unknown>>).map(
    (order) => ({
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
    }),
  );

  const serverListPagination: ServerListPagination = {
    page,
    pageSize,
    total: count ?? transformedOrders.length,
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <OrdersClient
        tenantId={tenant.id}
        initialOrders={transformedOrders}
        serverListPagination={serverListPagination}
        timeZone={resolveTenantTimezone(tenant)}
        cashierSince={cashierSince}
      />
    </div>
  );
}
