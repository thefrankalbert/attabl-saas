import type {
  Order,
  ItemStatus,
  Course,
  Tenant,
  OrderStatus,
  ServiceType,
  PaymentStatus,
} from '@/types/admin.types';

/** Colonnes de `orders` lues par la fiche (ligne brute de la base). */
interface OrderRow {
  id: string;
  tenant_id: string;
  order_number: string | null;
  table_number: string | null;
  status: string | null;
  total: number | string | null;
  created_at: string;
  server_id: string | null;
  service_type: string | null;
  payment_status: string | null;
  payment_method: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  notes: string | null;
  subtotal: number | string | null;
  tax_amount: number | string | null;
  service_charge_amount: number | string | null;
  discount_amount: number | string | null;
  tip_amount: number | string | null;
  house_account_id: string | null;
  room_number: string | null;
  display_currency: string | null;
  /** Jointure `server:admin_users!orders_server_id_fkey(id, full_name)` de la page. */
  server: { id: string; full_name: string | null } | null;
  order_items: unknown;
}

/**
 * Seulement ce que lit le recu (voir buildTenantForPrint): jamais la ligne
 * complete du restaurant (abonnement, ecran de verrouillage...) vers un
 * composant client.
 */
export function receiptTenantFields(
  tenant: Pick<Tenant, 'name' | 'slug' | 'address' | 'phone' | 'logo_url' | 'primary_color'>,
): Partial<Tenant> {
  return {
    name: tenant.name,
    slug: tenant.slug,
    address: tenant.address,
    phone: tenant.phone,
    logo_url: tenant.logo_url,
    primary_color: tenant.primary_color,
  };
}

/** Transform raw DB shape to match Order type. */
export function toAdminOrder(row: OrderRow): Order {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    order_number: row.order_number || undefined,
    table_number: row.table_number || 'N/A',
    status: (row.status || 'pending') as OrderStatus,
    total_price: Number(row.total || 0),
    total: Number(row.total || 0),
    created_at: row.created_at,
    server_id: row.server_id ?? undefined,
    service_type: (row.service_type ?? undefined) as ServiceType | undefined,
    payment_status: (row.payment_status ?? undefined) as PaymentStatus | undefined,
    payment_method: (row.payment_method ?? undefined) as Order['payment_method'],
    customer_name: row.customer_name ?? undefined,
    customer_phone: row.customer_phone ?? undefined,
    notes: row.notes ?? undefined,
    subtotal: row.subtotal ? Number(row.subtotal) : undefined,
    tax_amount: row.tax_amount ? Number(row.tax_amount) : undefined,
    service_charge_amount: row.service_charge_amount
      ? Number(row.service_charge_amount)
      : undefined,
    discount_amount: row.discount_amount ? Number(row.discount_amount) : undefined,
    tip_amount: Number(row.tip_amount || 0),
    house_account_id: row.house_account_id ?? undefined,
    room_number: row.room_number ?? undefined,
    display_currency: (row.display_currency ?? undefined) as Order['display_currency'],
    // ponytail: postes non lus par la fiche (seul le nom l'est), liste vide.
    server: row.server
      ? { id: row.server.id, full_name: row.server.full_name ?? '', postes: [] }
      : undefined,
    items: ((row.order_items as Array<Record<string, unknown>>) || []).map(
      (item: Record<string, unknown>) => ({
        id: (item.id as string) || '',
        name: (item.item_name as string) || 'Item inconnu',
        quantity: (item.quantity as number) || 0,
        price: (item.price_at_order as number) || 0,
        menu_item_id: item.menu_item_id as string | undefined,
        notes: item.notes as string | undefined,
        customer_notes: item.customer_notes as string | undefined,
        modifiers: item.modifiers as Array<{ name: string; price: number }> | undefined,
        item_status: item.item_status as ItemStatus | undefined,
        course: item.course as Course | undefined,
      }),
    ),
  };
}
