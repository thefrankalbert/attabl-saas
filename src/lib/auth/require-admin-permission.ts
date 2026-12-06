import 'server-only';
import { readTenantSlug } from '@/lib/auth/tenant-header';

import { headers } from 'next/headers';

import { getTenant } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import type { PermissionLevels, PermissionRequirement } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

import { redirectToLogin, redirectToMfa, redirectToUnauthorized } from './redirect-to-main';
import { resolveAdminPermission } from './resolve-admin-permission';

export interface AdminPermissionContext {
  tenantId: string;
  postes: Poste[];
  levels: PermissionLevels;
}

/**
 * Server-side route guard for admin pages.
 *
 * Enforces a single permission code for the authenticated user on the resolved
 * tenant; redirects to /unauthorized when it is missing, /login when there is
 * no session.
 *
 * This closes the gap where admin page ROUTES rendered for any authenticated
 * staff member regardless of role - sensitive write endpoints were already
 * permission-gated, but page shells (and their server-loaded data) were not.
 *
 * The resolution lives in `resolve-admin-permission`, shared with the
 * middleware gate: live membership (is_active, no deleted_at) OR live platform
 * super_admin, then the `permissionLevel` resolution (postes cumules).
 */
async function resolvePageAccess(site: string, permission: PermissionRequirement) {
  const headersList = await headers();
  const tenantSlug = readTenantSlug(headersList).slug || site;

  const supabase = await createClient();
  const [
    tenant,
    {
      data: { user },
      error: authError,
    },
  ] = await Promise.all([getTenant(tenantSlug), supabase.auth.getUser()]);

  if (!tenant) {
    redirectToUnauthorized();
  }

  if (authError || !user) {
    redirectToLogin();
  }

  const resolution = await resolveAdminPermission(supabase, user.id, tenant.id, permission);
  // Super-admin plateforme en aal1 sans ligne ici: l'invite de code, pas un
  // refus (meme cible que le layout admin). L'acces reste ferme sans aal2.
  if (resolution.needsMfa) {
    redirectToMfa(`/sites/${tenantSlug}/admin`);
  }
  return { tenantId: tenant.id, ...resolution };
}

export async function requireAdminPermission(
  site: string,
  permission: PermissionRequirement,
): Promise<AdminPermissionContext> {
  const { tenantId, allowed, postes, levels } = await resolvePageAccess(site, permission);

  if (!allowed || !postes) {
    redirectToUnauthorized();
  }

  return { tenantId, postes, levels };
}

/**
 * Garde des pages ouvertes a TOUT membre du restaurant (accueil, cuisine,
 * cartes, plats, categories, service, QR, aide): aucune permission exigee,
 * mais il faut etre membre vivant du restaurant ou super-admin.
 *
 * Sans elle, la page chargeait ses donnees en parallele du layout: le refus du
 * layout arrivait apres, et le contenu etait deja dans la reponse envoyee a un
 * utilisateur d'un autre restaurant.
 */
export async function requireAdminMember(site: string): Promise<AdminPermissionContext> {
  // Le droit demande ne sert pas a la decision: seule l'appartenance compte.
  const { tenantId, postes, levels } = await resolvePageAccess(site, 'menu.view');

  if (!postes) {
    redirectToUnauthorized();
  }

  return { tenantId, postes, levels };
}

/**
 * Non-redirecting permission check for pages that must stay reachable for all
 * roles but conditionally hide sensitive widgets (e.g. the admin dashboard home
 * hides revenue from members without `reports.money`).
 *
 * Returns `false` on any failure (no session, no tenant, non-member) so the
 * caller defaults to hiding the gated content.
 */
export async function getAdminPermission(
  site: string,
  permission: PermissionRequirement,
): Promise<boolean> {
  const headersList = await headers();
  const tenantSlug = readTenantSlug(headersList).slug || site;

  const supabase = await createClient();
  const [
    tenant,
    {
      data: { user },
    },
  ] = await Promise.all([getTenant(tenantSlug), supabase.auth.getUser()]);

  if (!tenant || !user) {
    return false;
  }

  const { allowed } = await resolveAdminPermission(supabase, user.id, tenant.id, permission);
  return allowed;
}
