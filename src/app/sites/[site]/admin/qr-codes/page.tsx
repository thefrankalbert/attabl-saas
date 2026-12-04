import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { headers } from 'next/headers';
import { QRCodePage } from './QRCodePage';
import { getTenantUrl } from '@/lib/constants';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { isTableTokenConfigured, signTableToken } from '@/lib/qr/table-token';
import { meetsRequirement } from '@/lib/permissions';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navQrCodes');
}

export const dynamic = 'force-dynamic';

export default async function QRCodesPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const { levels } = await requireAdminMember(site);
  // S3 (audit securite 2026-12-04): les QR de TABLE portent un jeton signe qui
  // ouvre la commande sur place. Seuls ceux qui gerent les QR (droit
  // `settings.edit`, celui de "Renouveler le QR" et de la reimpression) les
  // recoivent: un serveur, un cuisinier ou un ancien employe ne repart plus
  // avec les jetons de toutes les tables. Les autres gardent le QR de la carte.
  const canManageTableQr = meetsRequirement(levels, 'settings.edit');
  const headersList = await headers();
  const tenantSlug = headersList.get('x-tenant-slug') || site;

  // Get tenant data
  const tenant = await getTenant(tenantSlug);

  if (!tenant) {
    return <TenantNotFound />;
  }

  const supabase = await createClient();

  // Fetch tables, zones, menus, and saved QR designs in parallel
  const [{ data: zones }, { data: tables }, { data: menus }, { data: designs }] = await Promise.all(
    [
      supabase.from('zones').select('*').eq('tenant_id', tenant.id).order('name'),
      canManageTableQr
        ? supabase.from('tables').select('*').eq('tenant_id', tenant.id).order('table_number')
        : Promise.resolve({ data: [] }),
      supabase
        .from('menus')
        .select('id, name, slug, is_active')
        .eq('tenant_id', tenant.id)
        .is('parent_menu_id', null)
        .eq('is_active', true)
        .order('display_order', { ascending: true }),
      supabase
        .from('qr_designs')
        .select('id, name, is_default, config')
        .eq('tenant_id', tenant.id)
        .order('created_at', { ascending: true }),
    ],
  );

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

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <QRCodePage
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
      />
    </div>
  );
}
