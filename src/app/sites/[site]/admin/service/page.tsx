import { getTenant } from '@/lib/cache';
import TenantNotFound from '@/components/admin/TenantNotFound';
import ServiceManager from '@/components/admin/ServiceManager';
import { FeatureUpgradeWall } from '@/components/admin/FeatureUpgradeWall';
import { canAccessFeature } from '@/lib/plans/features';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';
import { getTranslations } from 'next-intl/server';
import AdminSrTitle from '@/components/admin/AdminSrTitle';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';
import { createClient } from '@/lib/supabase/server';
import { createVenueService } from '@/services/venue.service';
import { TablesVenueSelect } from '@/components/admin/settings/TablesVenueSelect';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navService');
}

export const dynamic = 'force-dynamic';

export default async function ServicePage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ venue?: string | string[] }>;
}) {
  const { site } = await params;
  const { venue: venueParam } = await searchParams;
  await requireAdminMember(site);
  const tTitle = await getTranslations('sidebar');
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);

  if (!tenant) {
    return <TenantNotFound />;
  }

  // Plan gate: floor plan + server assignments are Pro+ (see pricing-data.ts).
  const hasService = canAccessFeature(
    'canAccessService',
    tenant.subscription_plan as SubscriptionPlan | null,
    tenant.subscription_status as SubscriptionStatus | null,
    tenant.trial_ends_at,
  );

  if (!hasService) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <FeatureUpgradeWall
          feature="service"
          checkoutUrl={`/sites/${tenantSlug}/admin/subscription`}
          tenantId={tenant.id}
        />
      </div>
    );
  }

  // One venue at a time: `?venue=` is only honoured for the tenant's own
  // active venues (see venue.service), otherwise the stable default wins.
  const { venues, selected } = await createVenueService(await createClient()).selectVenue(
    tenant.id,
    venueParam,
  );

  // Devise de comptabilisation du tenant. Repli sur XAF, la devise par defaut du
  // produit, quand la colonne est vide - jamais une valeur en dur cote composant.
  return (
    <>
      <AdminSrTitle label={tTitle('navService')} />
      {venues.length > 1 && selected && (
        <div className="shrink-0 flex justify-end mb-3">
          <TablesVenueSelect venues={venues} venueId={selected.id} />
        </div>
      )}
      <ServiceManager
        key={selected?.id ?? 'none'}
        tenantId={tenant.id}
        venueId={selected?.id ?? null}
        currency={tenant.currency ?? 'XAF'}
      />
    </>
  );
}
