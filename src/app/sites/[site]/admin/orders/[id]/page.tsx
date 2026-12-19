import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { notFound } from 'next/navigation';
import SingleOrderClient from '@/components/admin/SingleOrderClient';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { ORDERS_VIEW } from '@/lib/admin-roles';
import type { CurrencyCode } from '@/types/admin.types';
import { receiptTenantFields, toAdminOrder } from './order-page-props';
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
    .select('*, order_items(*), server:admin_users!orders_server_id_fkey(id, full_name)')
    .eq('id', id)
    .eq('tenant_id', tenant.id)
    .single();

  if (!order) {
    notFound();
  }

  return (
    // A toutes les largeurs la page grandit et c'est main#main-content qui
    // defile: pas de min-h-0 ni d'overflow ici. Sous lg, le bas de la fiche
    // ("Enregistrer le paiement", "Offrir") restait coupe (469 px caches a 768);
    // a partir de lg, une hauteur bornee coupait la colonne d'actions
    // ("Annuler la commande" hors de vue a 1024x768, audit B129).
    <div className="flex-1 flex flex-col">
      <SingleOrderClient
        order={toAdminOrder(order)}
        tenant={receiptTenantFields(tenant)}
        currency={(order.display_currency as CurrencyCode) || 'XAF'}
      />
    </div>
  );
}
