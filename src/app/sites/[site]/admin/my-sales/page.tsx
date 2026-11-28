import { getTenant } from '@/lib/cache';
import { headers } from 'next/headers';
import TenantNotFound from '@/components/admin/TenantNotFound';
import MySalesClient from '@/components/admin/my-sales/MySalesClient';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { resolveTenantTimezone } from '@/lib/timezones';
import { adminPageMetadata } from '@/lib/admin-page-metadata';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navMySales');
}

export const dynamic = 'force-dynamic';

/**
 * "Mes ventes" (lot 2 des roles, decision 4) : les commandes que le membre a
 * servies et ce qu'il a encaisse. Droit `reports.own`, TOUTES les formules,
 * Starter compris : aucune garde de formule ici ni dans `get_my_sales`.
 */
export default async function MySalesPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  await requireAdminPermission(site, 'reports.own');
  const headersList = await headers();
  const tenantSlug = headersList.get('x-tenant-slug') || site;

  const tenant = await getTenant(tenantSlug);
  if (!tenant) {
    return <TenantNotFound />;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <MySalesClient
        tenantId={tenant.id}
        currency={tenant.currency || 'XAF'}
        timezone={resolveTenantTimezone(tenant)}
      />
    </div>
  );
}
