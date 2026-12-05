import type { Metadata } from 'next';
import { storefrontPageMetadata } from '@/lib/storefront-page-metadata';
import { getCachedTenant } from '@/lib/cache';
import { notFound } from 'next/navigation';
import ClientOrders from '@/components/tenant/ClientOrders';
import OrdersTabs from '@/components/tenant/OrdersTabs';
import { getTranslations } from 'next-intl/server';
import { LargeTitle } from '@/components/tenant/app-shell/LargeTitle';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ site: string }>;
}): Promise<Metadata> {
  const { site } = await params;
  return storefrontPageMetadata(site, 'ordersTitle');
}

export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ history?: string }>;
}) {
  const { site } = await params;
  const resolvedSearch = await searchParams;
  const showHistory = resolvedSearch.history === 'true';
  const tenantSlug = await resolvePageTenantSlug(site);

  if (!tenantSlug) return notFound();

  // Lecture par le cache service_role: un convive connecte (autre restaurant,
  // compte de test) n'a pas le droit de lire la ligne `tenants` d'un restaurant
  // dont il n'est pas membre (policy resserree, constat T-02).
  const tenant = await getCachedTenant(tenantSlug);

  if (!tenant || !tenant.is_active) return notFound();

  const t = await getTranslations('tenant');

  return (
    <div className="h-full bg-white text-[var(--color-ink)]">
      {/* Grand titre: defile avec le contenu. Seuls les onglets pilules restent colles. */}
      <div className="max-w-lg mx-auto px-4 pt-4">
        <LargeTitle>{t('ordersTitle')}</LargeTitle>
      </div>
      <div className="sticky top-0 z-40 bg-white">
        <div className="max-w-lg mx-auto px-4 pt-3 pb-3">
          <OrdersTabs
            tenantSlug={tenantSlug}
            showHistory={showHistory}
            activeLabel={t('ordersActive')}
            historyLabel={t('ordersHistory')}
          />
        </div>
      </div>

      <div className="max-w-lg mx-auto px-4 pt-4 pb-28">
        <ClientOrders
          tenantSlug={tenantSlug}
          tenantId={tenant.id}
          currency={tenant.currency || 'XAF'}
          showHistory={showHistory}
        />
      </div>
    </div>
  );
}
