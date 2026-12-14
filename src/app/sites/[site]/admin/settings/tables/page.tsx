import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { TablesClient } from '@/components/admin/settings/TablesClient';
import { redirectToLogin } from '@/lib/auth/redirect-to-main';
import { requireAdminPermission } from '@/lib/auth/require-admin-permission';
import { FeatureUpgradeWall } from '@/components/admin/FeatureUpgradeWall';
import { canAccessFeature } from '@/lib/plans/features';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';
import { sortByTableNumber } from '@/lib/utils/table-order';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { TablesVenueSelect } from '@/components/admin/settings/TablesVenueSelect';
import { resolveSelectedVenue, sortVenues } from '@/lib/utils/venue-selection';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navTables');
}

export const dynamic = 'force-dynamic';

export default async function TablesPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ venue?: string | string[] }>;
}) {
  const { site } = await params;
  const { venue: venueParam } = await searchParams;
  await requireAdminPermission(site, 'settings.edit');
  const supabase = await createClient();

  // --- Auth check --------------------------------------
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirectToLogin();
  }

  // Resolve tenant from URL slug
  const tenant = await getTenant(site);

  if (!tenant) {
    redirectToLogin();
  }

  // Verify user belongs to this tenant
  const { data: adminUser } = await supabase
    .from('admin_users')
    .select('tenant_id')
    .eq('user_id', user.id)
    .eq('tenant_id', tenant.id)
    .single();

  if (!adminUser) {
    redirectToLogin();
  }

  // Plan gate: table zones + floor management are Pro+ (see pricing-data.ts).
  const hasTables = canAccessFeature(
    'canAccessTables',
    tenant.subscription_plan as SubscriptionPlan | null,
    tenant.subscription_status as SubscriptionStatus | null,
    tenant.trial_ends_at,
  );

  if (!hasTables) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <FeatureUpgradeWall
          feature="tables"
          checkoutUrl={`/sites/${site}/admin/subscription`}
          tenantId={tenant.id}
        />
      </div>
    );
  }

  const tenantId = tenant.id;

  // --- Fetch or create venue ---------------------------
  let { data: venues } = await supabase.from('venues').select('*').eq('tenant_id', tenantId);

  if (!venues || venues.length === 0) {
    const { data: newVenue, error: venueErr } = await supabase
      .from('venues')
      .insert([
        {
          tenant_id: tenantId,
          // Audit B60: `slug` est obligatoire et `is_default` n'existe pas en
          // base; l'insertion echouait a chaque affichage de la page.
          slug: 'main',
          name: 'Principal',
        },
      ])
      .select()
      .single();

    if (venueErr || !newVenue) {
      // Fallback: render empty state
      return (
        <TablesClient
          tenantId={tenantId}
          venueId=""
          initialZones={[]}
          initialTables={[]}
          initialSelectedZoneId={null}
        />
      );
    }

    venues = [newVenue];
  }

  // `?venue=` is only honoured when it is one of THIS tenant's venues (the
  // query above is filtered by tenant_id); otherwise the stable default wins.
  const venueChoices = sortVenues(
    venues.map((v) => ({
      id: v.id as string,
      name: v.name as string,
      created_at: v.created_at as string,
    })),
  );
  const venueId = (resolveSelectedVenue(venueChoices, venueParam) ?? venueChoices[0]).id;

  // --- Fetch zones -------------------------------------
  const { data: zonesData } = await supabase
    .from('zones')
    .select('*')
    .eq('venue_id', venueId)
    .order('display_order');

  const zones = zonesData || [];

  // --- Fetch tables for first zone ---------------------
  let initialTables: {
    id: string;
    zone_id: string;
    table_number: string;
    display_name: string;
    capacity: number;
    is_active: boolean;
  }[] = [];
  let selectedZoneId: string | null = null;

  if (zones.length > 0) {
    selectedZoneId = zones[0].id;
    const { data: tablesData } = await supabase
      .from('tables')
      .select('*')
      .eq('zone_id', zones[0].id)
      .order('table_number');

    initialTables = sortByTableNumber((tablesData || []) as typeof initialTables);
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {venueChoices.length > 1 && (
        <div className="shrink-0 flex justify-end mb-3">
          <TablesVenueSelect venues={venueChoices} venueId={venueId} />
        </div>
      )}
      <TablesClient
        key={venueId}
        tenantId={tenantId}
        venueId={venueId}
        initialZones={zones}
        initialTables={initialTables}
        initialSelectedZoneId={selectedZoneId}
      />
    </div>
  );
}
