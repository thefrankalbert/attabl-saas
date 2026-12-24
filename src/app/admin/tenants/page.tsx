import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import TenantsPageClient from './tenants-page-client';
import { APP_VERSION } from '@/lib/app-version';
import { mapMembershipRows, pickHomeTenantSlug } from '@/lib/auth/post-login-destination';
import { toPostes } from '@/lib/permissions';
import { enforceMfa, enforcePasswordStepDone, enforcePlateforme } from '@/lib/auth/mfa-guard';
import {
  resolveDisplayedSubscriptionStatus,
  storefrontAccessForTenant,
} from '@/lib/billing/lapsed-trial';
import { isLocked } from './command-center.derive';
import { THEME_COOKIE, parseDarkTheme, themeFollowsSystem } from '@/lib/admin-shell-prefs';
import type { Tenant } from '@/types/command-center.types';

export const dynamic = 'force-dynamic';

const TENANT_COLUMNS =
  'id, slug, name, subscription_status, subscription_plan, is_active, suspended_at, trial_ends_at, currency, logo_url, banner_url, primary_color, city, establishment_type, timezone, service_day_start_hour';

type TenantRow = Tenant & { trial_ends_at?: string | null; freeze_reason?: string | null };

/**
 * Statut montre par l'admin (un essai expire non encore gele est `frozen`) et
 * carte publique consultable, par la regle de la vitrine (`storefrontAccess`).
 * `tenantId` vient toujours de la base, jamais du client.
 */
function withAccess(rows: TenantRow[]): Promise<Tenant[]> {
  return Promise.all(
    rows.map(async ({ freeze_reason, ...t }) => ({
      ...t,
      subscription_status: await resolveDisplayedSubscriptionStatus(t.id, t),
      menu_open: (await storefrontAccessForTenant(t.id, { ...t, freeze_reason })) !== 'closed',
    })),
  );
}

/** Cause du gel, lisible en service_role seulement: elle donne droit a la grace. */
async function withFreezeReasons(rows: TenantRow[]): Promise<TenantRow[]> {
  const frozen = rows.filter((t) => t.subscription_status === 'frozen').map((t) => t.id);
  if (frozen.length === 0) return rows;
  const { data } = await createAdminClient()
    .from('tenants')
    .select('id, freeze_reason')
    .in('id', frozen);
  const reasons = new Map((data ?? []).map((r) => [r.id, r.freeze_reason as string | null]));
  return rows.map((t) => ({ ...t, freeze_reason: reasons.get(t.id) ?? null }));
}

export default async function TenantsPage() {
  // Meme reglage de theme que le tableau de bord, lu par le serveur: pas
  // d'eclair clair avant le sombre.
  const cookieStore = await cookies();
  const themeCookie = cookieStore.get(THEME_COOKIE)?.value;
  const initialDark = parseDarkTheme(themeCookie);
  const followsSystemTheme = themeFollowsSystem(themeCookie);

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }
  enforcePasswordStepDone(user);

  // Check if the user is a super_admin or holds the owner poste in any tenant.
  //
  // ADMIN-TENANTS-BAN. `is_active` et `deleted_at` sont filtres ici comme
  // partout ailleurs dans le code. Cette page etait la SEULE exception, et la
  // consequence n'etait pas theorique: un owner banni gardait l'acces, et la
  // branche owner recharge ensuite ses etablissements via createAdminClient()
  // (service_role, donc RLS contournee). Un compte banni portant un
  // `is_super_admin` historique obtenait l'annuaire de TOUS les tenants.
  //
  // Le filtre vit sur la requete plutot que dans isSuperAdmin(): il faut aussi
  // assainir la derivation `isOwner` et le `full_name` lus plus bas, que le
  // helper ne couvre pas.
  const { data: adminUsers } = await supabase
    .from('admin_users')
    .select('is_super_admin, postes, full_name, tenant_id, tenants(slug, created_at)')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .is('deleted_at', null);

  const isSuperAdmin = (adminUsers || []).some((au) => au.is_super_admin === true);

  const isOwner = (adminUsers || []).some((au) => toPostes(au.postes).includes('owner'));

  // Only super admins and owners can access this page.
  //
  // Un utilisateur CONNECTE ne doit jamais voir de 404: cette page repondait
  // `notFound()`, et comme la connexion y envoyait tout le monde, un serveur ou
  // un cuisinier invite depuis l'espace admin tombait sur "Page not found" a
  // chaque connexion. On le renvoie desormais a son espace. Rien n'est ouvert
  // ici: l'annuaire lui-meme reste refuse, et son espace verifie ses droits
  // page par page.
  if (!isSuperAdmin && !isOwner) {
    const slug = pickHomeTenantSlug(mapMembershipRows(adminUsers));
    redirect(slug ? `/sites/${slug}/admin` : '/unauthorized');
  }

  // Double authentification (K6.13): obligatoire pour le super administrateur;
  // pour un proprietaire qui l'a activee, une session aal1 ne suffit pas.
  await enforceMfa(supabase, user, { next: '/admin/tenants', requireEnrollment: isSuperAdmin });
  // Le super administrateur n'entre qu'avec une session de plateforme conforme:
  // facteurs approuves, dernier code de moins de 12 h.
  if (isSuperAdmin) await enforcePlateforme(supabase, user, { next: '/admin/tenants' });

  // Server-side data fetching - never let the client query tenants directly
  const userName = adminUsers?.[0]?.full_name || user.email?.split('@')[0] || '';

  if (isSuperAdmin) {
    // Super admin: at hundreds+ of tenants, loading every tenant and then
    // aggregating orders over the full set is an O(all tenants x all orders)
    // scan that defeats the per-tenant indexes. We bound the initial load to a
    // sane page and expose the true platform totals separately. The full tenant
    // directory is still reachable via the search dialog (see the client), and
    // the precise per-tenant rollups for the long tail belong to the DB rollup
    // wave (E) - this wave only bounds the work done in code.
    const adminSupabase = createAdminClient();

    const SUPERADMIN_TENANT_LIMIT = 50;
    // Hard upper bound on the orders-free directory used only to make any tenant
    // findable via search. Stays in code-level territory; if a deployment ever
    // exceeds this, the DB rollup wave (E) should replace it with a paginated,
    // server-side tenant search.
    const SUPERADMIN_DIRECTORY_LIMIT = 2000;

    // Le compte prive `__platform` (porte l'adhesion du super administrateur) et
    // les restaurants supprimes ne sont pas des sites a piloter: sans ce filtre,
    // ils etaient comptes ("1 / 3 en ligne") et declenchaient une fausse alerte
    // "Site desactive" (verification du 2026-12-19, KO-1). Filtres repetes sur
    // chaque requete: une fonction commune ferait perdre le typage de select().
    const [tenantsRes, directoryRes, activeCountRes, totalCountRes] = await Promise.all([
      adminSupabase
        .from('tenants')
        .select(`${TENANT_COLUMNS}, freeze_reason`)
        .neq('slug', '__platform')
        .is('deleted_at', null)
        .order('name')
        .limit(SUPERADMIN_TENANT_LIMIT),
      adminSupabase
        .from('tenants')
        .select(
          'id, slug, name, subscription_status, subscription_plan, is_active, logo_url, primary_color',
        )
        .neq('slug', '__platform')
        .is('deleted_at', null)
        .order('name')
        .limit(SUPERADMIN_DIRECTORY_LIMIT),
      adminSupabase
        .from('tenants')
        .select('id', { count: 'exact', head: true })
        .neq('slug', '__platform')
        .is('deleted_at', null)
        .eq('is_active', true),
      adminSupabase
        .from('tenants')
        .select('id', { count: 'exact', head: true })
        .neq('slug', '__platform')
        .is('deleted_at', null),
    ]);

    const tenants = await withAccess((tenantsRes.data || []) as unknown as TenantRow[]);

    return (
      <TenantsPageClient
        serverMode="superadmin"
        serverUserName={userName}
        serverTenants={tenants}
        serverDirectory={(directoryRes.data || []) as unknown as Tenant[]}
        serverTotalLocations={totalCountRes.count ?? tenants.length}
        // Tous charges: meme regle que les cartes. Au-dela de la limite: le
        // compte de la base (un essai expire non encore gele y reste en ligne).
        serverActiveLocations={
          (totalCountRes.count ?? 0) > tenants.length
            ? (activeCountRes.count ?? 0)
            : tenants.filter((t) => !isLocked(t)).length
        }
        initialDark={initialDark}
        followsSystemTheme={followsSystemTheme}
        appVersion={APP_VERSION}
      />
    );
  }

  // Owner: fetch ONLY the tenants this user OWNS. Une ligne admin_users d'un
  // autre poste (serveur, gerant d'un restaurant voisin) ne donne pas acces au
  // plan, a l'abonnement ni aux chiffres de ce restaurant (audit d'equipe du
  // 2026-11-27, onboarding C1). Lecture par le client de session (veille lot 1
  // bis) : la politique "Membres: leurs restaurants avant double
  // authentification" (20261124210700) rend les restaurants dont il est membre
  // vivant, et ces colonnes sont lisibles par `authenticated` (20261109100356).
  const tenantIds = (adminUsers || [])
    .filter((au) => toPostes(au.postes).includes('owner'))
    .map((au) => au.tenant_id)
    .filter(Boolean);
  const { data: ownerTenants } = await supabase
    .from('tenants')
    .select(TENANT_COLUMNS)
    .in('id', tenantIds.length > 0 ? tenantIds : ['__none__'])
    // Un restaurant mis a la corbeille n'est plus pilote (verification du
    // 2026-12-19): sans ce filtre, il restait affiche et compte.
    .is('deleted_at', null)
    // Ordre stable d'une visite a l'autre (meme tri que la vue plateforme).
    .order('name');

  // Owner mode is inherently bounded: only the tenants linked to this user via
  // admin_users are ever loaded. Totals reflect that same set.
  const tenants = await withAccess(
    await withFreezeReasons((ownerTenants || []) as unknown as TenantRow[]),
  );
  return (
    <TenantsPageClient
      serverMode="owner"
      serverUserName={userName}
      serverTenants={tenants}
      serverTotalLocations={tenants.length}
      serverActiveLocations={tenants.filter((t) => !isLocked(t)).length}
      initialDark={initialDark}
      followsSystemTheme={followsSystemTheme}
      appVersion={APP_VERSION}
    />
  );
}
