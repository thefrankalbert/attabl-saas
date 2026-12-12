import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { notFound } from 'next/navigation';
import SingleOrderClient from '@/components/admin/SingleOrderClient';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { ORDERS_VIEW } from '@/lib/admin-roles';
import type { Order, ItemStatus, Course, CurrencyCode } from '@/types/admin.types';
import { adminPageMetadata } from '@/lib/admin-page-metadata';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navOrders');
}

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ site: string; id: string }>;
}

export default async function SingleOrderPage({ params }: PageProps) {
  const { site, id } = await params;
  await requireAdminPermission(site, ORDERS_VIEW);

  // Resolve tenant from site slug to scope the query
  const tenant = await getTenant(site);

  if (!tenant) {
    notFound();
  }

  const supabase = await createClient();

  const { data: order } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('id', id)
    .eq('tenant_id', tenant.id)
    .single();

  if (!order) {
    notFound();
  }

  // Transform raw DB shape to match Order type
  const transformedOrder: Order = {
    id: order.id,
    tenant_id: order.tenant_id,
    order_number: order.order_number || undefined,
    table_number: order.table_number || 'N/A',
    status: order.status || 'pending',
    total_price: Number(order.total || 0),
    total: Number(order.total || 0),
    created_at: order.created_at,
    server_id: order.server_id,
    service_type: order.service_type,
    payment_status: order.payment_status,
    payment_method: order.payment_method,
    customer_name: order.customer_name,
    customer_phone: order.customer_phone,
    notes: order.notes,
    subtotal: order.subtotal ? Number(order.subtotal) : undefined,
    tax_amount: order.tax_amount ? Number(order.tax_amount) : undefined,
    service_charge_amount: order.service_charge_amount
      ? Number(order.service_charge_amount)
      : undefined,
    discount_amount: order.discount_amount ? Number(order.discount_amount) : undefined,
    items: ((order.order_items as Array<Record<string, unknown>>) || []).map(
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

  return (
    // A toutes les largeurs la page grandit et c'est main#main-content qui
    // defile: pas de min-h-0 ni d'overflow ici. Sous lg, le bas de la fiche
    // ("Enregistrer le paiement", "Offrir") restait coupe (469 px caches a 768);
    // a partir de lg, une hauteur bornee coupait la colonne d'actions
    // ("Annuler la commande" hors de vue a 1024x768, audit B129).
    <div className="flex-1 flex flex-col">
      <SingleOrderClient
        order={transformedOrder}
        // Seulement ce que lit le recu: jamais la ligne complete du restaurant
        // (abonnement, ecran de verrouillage...) vers un composant client.
        tenant={{
          name: tenant.name,
          slug: tenant.slug,
          address: tenant.address,
          phone: tenant.phone,
          logo_url: tenant.logo_url,
          primary_color: tenant.primary_color,
        }}
        currency={(order.display_currency as CurrencyCode) || 'XAF'}
      />
    </div>
  );
}
