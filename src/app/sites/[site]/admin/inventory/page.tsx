import { getTenant } from '@/lib/cache';
import TenantNotFound from '@/components/admin/TenantNotFound';
import InventoryClient from '@/components/admin/InventoryClient';
import { FeatureUpgradeWall } from '@/components/admin/FeatureUpgradeWall';
import { canAccessFeature } from '@/lib/plans/features';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navInventory');
}

export const dynamic = 'force-dynamic';

export default async function InventoryPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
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
          establishmentType={tenant.establishment_type}
          checkoutUrl={`/sites/${tenantSlug}/admin/subscription`}
          tenantId={tenant.id}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <InventoryClient
        tenantId={tenant.id}
        currency={tenant.currency || 'XAF'}
        tenantSlug={tenantSlug}
      />
    </div>
  );
}
