import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { QRCodePage } from './QRCodePage';
import { getTenantUrl } from '@/lib/constants';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { isTableTokenConfigured, signTableToken } from '@/lib/qr/table-token';
import { meetsRequirement } from '@/lib/permissions';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';
import { createVenueService } from '@/services/venue.service';
import { TablesVenueSelect } from '@/components/admin/settings/TablesVenueSelect';
import { FeatureUpgradeWall } from '@/components/admin/FeatureUpgradeWall';
import { canAccessFeature } from '@/lib/plans/features';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navQrCodes');
}

export const dynamic = 'force-dynamic';

export default async function QRCodesPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ venue?: string | string[] }>;
}) {
  const { site } = await params;
  const { venue: venueParam } = await searchParams;
  const { levels } = await requireAdminMember(site);
  // S3 (audit securite 2026-12-04): les QR de TABLE portent un jeton signe qui
  // ouvre la commande sur place. Seuls ceux qui gerent les QR (droit
  // `settings.edit`, celui de "Renouveler le QR" et de la reimpression) les
  // recoivent: un serveur, un cuisinier ou un ancien employe ne repart plus
  // avec les jetons de toutes les tables. Les autres gardent le QR de la carte.
  const canManageTableQr = meetsRequirement(levels, 'settings.edit');
  const tenantSlug = await resolvePageTenantSlug(site);

  // Get tenant data
  const tenant = await getTenant(tenantSlug);

  if (!tenant) {
    return <TenantNotFound />;
  }

  // M1 (audit fonctionnel 2026-12-18): la personnalisation du QR (modele,
  // couleurs, logo) est Pro et plus. L'action d'enregistrement la gardait deja,
  // mais l'ecran et le telechargement la livraient a tout le monde. Meme regle
  // que l'action: le plan effectif (l'essai donne Business).
  const qrCustomizationAllowed = canAccessFeature(
    'canAccessQrCustomization',
    tenant.subscription_plan as SubscriptionPlan | null,
    tenant.subscription_status as SubscriptionStatus | null,
    tenant.trial_ends_at,
  );

  const supabase = await createClient();

  // One venue at a time: `?venue=` is only honoured for the tenant's own
  // active venues, otherwise the stable default wins.
  const { venues, selected } = await createVenueService(supabase).selectVenue(
    tenant.id,
    venueParam,
  );
  const venueId = selected?.id ?? null;

  // The venue's zones first: its tables are the ones in those zones.
  const { data: zones } = venueId
    ? await supabase
        .from('zones')
        .select('*')
        .eq('tenant_id', tenant.id)
        .eq('venue_id', venueId)
        .order('name')
    : { data: [] };
  const zoneIds = (zones ?? []).map((z) => z.id as string);

  // Fetch tables, menus, and saved QR designs in parallel
  const [{ data: tables }, { data: menus }, { data: designs }] = await Promise.all([
    canManageTableQr && zoneIds.length > 0
      ? supabase
          .from('tables')
          .select('*')
          .eq('tenant_id', tenant.id)
          .in('zone_id', zoneIds)
          .order('table_number')
      : Promise.resolve({ data: [] }),
    supabase
      .from('menus')
      .select('id, name, slug, is_active')
      .eq('tenant_id', tenant.id)
      .is('parent_menu_id', null)
      .eq('is_active', true)
      .order('display_order', { ascending: true }),
    qrCustomizationAllowed
      ? supabase
          .from('qr_designs')
          .select('id, name, is_default, config')
          .eq('tenant_id', tenant.id)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  // Construct menu URL - use subdomain format (e.g. https://radisson.attabl.com)
  // The middleware rewrites subdomain requests to /sites/{slug}/ internally
  const menuUrl = getTenantUrl(tenant.slug);

  // D5: le jeton signe de chaque table est calcule ICI, cote serveur: le
  // secret ne quitte jamais le serveur. Secret absent = aucun jeton.
  const tableTokens: Record<string, string> = {};
  for (const table of tables || []) {
    const token = signTableToken({
      tenantId: tenant.id,
      tableId: table.id as string,
      version: Number((table as { qr_version?: number }).qr_version ?? 1),
    });
    if (token) tableTokens[table.id as string] = token;
  }

  // No min-h-0: the page must grow with its content, or the bottom-nav spacer
  // lands in the middle of it.
  return (
    <div className="flex-1 flex flex-col">
      {venues.length > 1 && selected && (
        <div className="shrink-0 flex justify-end mb-3">
          <TablesVenueSelect venues={venues} venueId={selected.id} />
        </div>
      )}
      <QRCodePage
        key={venueId ?? 'none'}
        tenant={{
          name: tenant.name,
          slug: tenant.slug,
          logoUrl: tenant.logo_url,
          primaryColor: tenant.primary_color || '#000000',
        }}
        menuUrl={menuUrl}
        zones={zones || []}
        tables={tables || []}
        menus={(menus || []) as { id: string; name: string; slug: string; is_active: boolean }[]}
        designs={designs || []}
        tenantId={tenant.id}
        tableTokens={tableTokens}
        signingReady={isTableTokenConfigured()}
        tableQrRestricted={!canManageTableQr}
        customizationWall={
          qrCustomizationAllowed ? undefined : (
            <FeatureUpgradeWall
              feature="qrCustomization"
              checkoutUrl={`/sites/${tenant.slug}/admin/subscription`}
              // Pas de tenantId: le mur est rendu a chaque visite (impression
              // comprise), il ne doit pas compter une tentative d'acces.
            />
          )
        }
      />
    </div>
  );
}
