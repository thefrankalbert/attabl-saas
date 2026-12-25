import { getTenant } from '@/lib/cache';
import { resolveTenantTimezone } from '@/lib/timezones';
import { createClient } from '@/lib/supabase/server';
import { createInventoryService } from '@/services/inventory.service';
import { canAccessFeature } from '@/lib/plans/features';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { FeatureUpgradeWall } from '@/components/admin/FeatureUpgradeWall';
import { StockReportClient } from '@/components/admin/reports/inventory/StockReportClient';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';
import type { CurrencyCode } from '@/types/admin.types';
import { getTranslations } from 'next-intl/server';
import AdminSrTitle from '@/components/admin/AdminSrTitle';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('inventory', 'stockReportLabel');
}

export const dynamic = 'force-dynamic';

export default async function InventoryReportsPage({
  params,
}: {
  params: Promise<{ site: string }>;
}) {
  const { site } = await params;
  const tTitle = await getTranslations('sidebar');
  await requireAdminPermission(site, 'inventory.view');
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);
  if (!tenant) {
    return <TenantNotFound />;
  }

  const hasInventory = canAccessFeature(
    'canAccessInventory',
    tenant.subscription_plan as SubscriptionPlan | null,
    tenant.subscription_status as SubscriptionStatus | null,
    tenant.trial_ends_at,
  );
  if (!hasInventory) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <FeatureUpgradeWall
          feature="inventory"
          checkoutUrl={`/sites/${tenantSlug}/admin/subscription`}
          tenantId={tenant.id}
        />
      </div>
    );
  }

  const supabase = await createClient();
  const stock = await createInventoryService(supabase).getStockStatus(tenant.id);

  // Format the date server-side to avoid a hydration mismatch.
  const generatedAt = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeZone: resolveTenantTimezone(tenant),
  }).format(new Date());

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <AdminSrTitle label={tTitle('navReports')} />
      <StockReportClient
        tenant={{
          name: tenant.name,
          logoUrl: tenant.logo_url,
          address: tenant.address,
          city: tenant.city,
          country: tenant.country,
          phone: tenant.phone,
        }}
        stock={stock}
        currency={(tenant.currency || 'XAF') as CurrencyCode}
        generatedAt={generatedAt}
      />
    </div>
  );
}
