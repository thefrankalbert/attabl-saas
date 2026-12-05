import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import MenusClient from '@/components/admin/MenusClient';
import { redirectToLogin } from '@/lib/auth/redirect-to-main';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navMenus');
}

export const dynamic = 'force-dynamic';

interface MenusPageProps {
  params: Promise<{ site: string }>;
}

export default async function MenusPage({ params }: MenusPageProps) {
  const { site } = await params;
  await requireAdminMember(site);
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);

  if (!tenant) redirectToLogin();

  const supabase = await createClient();

  const { data: menus, error: menusError } = await supabase
    .from('menus')
    .select(
      '*, venue:venues(id, name, slug), children:menus!parent_menu_id(id, name, name_en, slug, is_active, display_order), category_stats:categories(menu_items(count))',
    )
    .eq('tenant_id', tenant.id)
    .is('parent_menu_id', null)
    // Plats supprimes (suppression logique) exclus du compteur, comme dans le detail.
    .is('categories.menu_items.deleted_at', null)
    .order('display_order', { ascending: true });

  // Une requete en echec ne doit pas s'afficher comme "aucune carte".
  if (menusError) throw menusError;

  const { data: venues } = await supabase
    .from('venues')
    .select('*')
    .eq('tenant_id', tenant.id)
    .eq('is_active', true)
    .order('name');

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <MenusClient
        tenantId={tenant.id}
        tenantSlug={tenant.slug}
        initialMenus={menus || []}
        venues={venues || []}
        currency={(tenant.currency as 'XAF' | 'EUR' | 'USD') || 'XAF'}
      />
    </div>
  );
}
