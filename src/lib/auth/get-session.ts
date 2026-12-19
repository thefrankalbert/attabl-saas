import { headers } from 'next/headers';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { isMfaLevelSatisfied, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import {
  FENETRE_SENSIBLE_SECONDES,
  refusPlateforme,
  verifierSessionPlateforme,
  type RaisonRefusPlateforme,
} from '@/lib/auth/session-plateforme';
import {
  pendingPasswordStep,
  PASSWORD_RESET_REQUIRED_CODE,
  PASSWORD_RESET_REQUIRED_MESSAGE,
} from '@/lib/auth/password-step';
import { createClient } from '@/lib/supabase/server';
import { logger } from '@/lib/logger';
import { resolveMemberLevelsWithStatus } from '@/lib/auth/member-rights';
import {
  isOwner,
  meetsRequirement,
  toPermissionMap,
  toPostes,
  type PermissionLevels,
  type PermissionRequirement,
} from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';

/**
 * Authentication & authorization helpers.
 *
 * Usage in API routes:
 *   const { user, supabase } = await getAuthenticatedUser();
 *
 * Usage in protected server actions:
 *   const { user, tenantId, postes, supabase } = await getAuthenticatedUserWithTenant();
 */

export interface AuthenticatedUser {
  user: { id: string; email: string };
  supabase: Awaited<ReturnType<typeof createClient>>;
}

export interface AuthenticatedUserWithTenant extends AuthenticatedUser {
  tenantId: string;
  /** Postes cumules du membre (`['owner']` pour un super administrateur virtuel). */
  postes: Poste[];
  isOwner: boolean;
  /** Niveau effectif des 22 droits, resolu comme la base le fait. */
  levels: PermissionLevels;
  /** Vrai si `levels` est ferme par une panne de lecture des reglages (echec ferme). */
  levelsDegraded?: boolean;
  /**
   * The actor's own `admin_users.id` (the membership-row PK) for this tenant.
   * Needed when writing FK columns that reference admin_users(id) - e.g.
   * `admin_users.created_by`, `invitations.invited_by`. This is NOT the auth
   * user id (`user.id` == `admin_users.user_id`).
   */
  adminUserId: string;
  /**
   * Vrai quand l'acces vient du statut de super administrateur (proprietaire
   * virtuel d'un restaurant dont il n'est pas membre). La garde exige alors
   * deja un code de moins de 15 min et une trace au journal de la plateforme.
   */
  estProprietaireVirtuel: boolean;
}

/**
 * Exigence explicite "etre membre vivant du restaurant, sans droit particulier".
 * A passer a `getAuthenticatedUserForTenant` par les rares gestes ouverts a
 * toute l'equipe (vider SA cloche de notifications). Nommee expres : une garde
 * sans exigence ne doit jamais etre un oubli.
 */
export const MEMBER_ONLY = 'member-only' as const;

/** Ce qu'une garde par restaurant exige : un droit, ou l'appartenance nommee. */
export type TenantGuardRequirement = PermissionRequirement | typeof MEMBER_ONLY;

interface MembershipRow {
  id: string;
  tenant_id: string;
  postes: unknown;
  permission_overrides: unknown;
}

/**
 * Resout les droits d'une ligne de membre et applique l'exigence de la garde.
 * Meme resolution que la base (`tenant_permission_level`) : proprietaire,
 * reglage par personne, puis cumul des postes avec les reglages du restaurant.
 * Leve 403 si l'exigence n'est pas remplie.
 *
 * Partage par getAuthenticatedUserWithTenant et getAuthenticatedUserForTenant :
 * un droit retire par le proprietaire mord donc a la frontiere de l'ecriture.
 */
async function resolveMembership(
  supabase: Awaited<ReturnType<typeof createClient>>,
  user: AuthenticatedUser['user'],
  row: MembershipRow,
  requirement: TenantGuardRequirement | undefined,
  virtualOwnerOf?: string,
): Promise<AuthenticatedUserWithTenant> {
  const tenantId = virtualOwnerOf ?? row.tenant_id;
  const postes: Poste[] = virtualOwnerOf ? ['owner'] : toPostes(row.postes);
  const member = {
    postes,
    permission_overrides: virtualOwnerOf ? null : toPermissionMap(row.permission_overrides),
  };
  const { levels, degraded } = await resolveMemberLevelsWithStatus(supabase, tenantId, member);

  if (requirement && requirement !== MEMBER_ONLY && !meetsRequirement(levels, requirement)) {
    // Le code (refus metier) seulement si les reglages ont ete lus: des droits
    // fermes par une panne ne sont pas un refus definitif.
    throw new AuthError(
      'Permissions insuffisantes',
      403,
      degraded ? undefined : PERMISSION_DENIED_CODE,
    );
  }

  return {
    user,
    tenantId,
    postes,
    isOwner: isOwner(member),
    levels,
    levelsDegraded: degraded,
    adminUserId: row.id,
    estProprietaireVirtuel: virtualOwnerOf !== undefined,
    supabase,
  };
}

/**
 * Get the currently authenticated user or throw.
 * Use in API routes and server actions that require authentication.
 *
 * @throws {AuthError} with status 401 if not authenticated
 */
export async function getAuthenticatedUser(): Promise<AuthenticatedUser> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new AuthError('Non authentifié', 401);
  }

  // Mot de passe a definir (lien de recuperation ou d'activation): aucune action
  // ni API protegee tant que /api/reset-password n'a pas reussi. Drapeau serveur.
  if (pendingPasswordStep(user)) {
    throw new AuthError(PASSWORD_RESET_REQUIRED_MESSAGE, 403, PASSWORD_RESET_REQUIRED_CODE);
  }

  await assertMfaSatisfied(supabase, user);

  return {
    user: { id: user.id, email: user.email ?? '' },
    supabase,
  };
}

/**
 * Get the authenticated user AND their tenant.
 * Use in server actions and API routes that need tenant context.
 *
 * @throws {AuthError} with status 401 if not authenticated
 * @throws {AuthError} with status 403 if user has no tenant
 */
export async function getAuthenticatedUserWithTenant(
  requiredPermission?: PermissionRequirement,
): Promise<AuthenticatedUserWithTenant> {
  const { user, supabase } = await getAuthenticatedUser();

  // Prefer the tenant of the CURRENT request context. The middleware injects
  // `x-tenant-slug` for tenant-scoped admin paths; without this, a multi-tenant
  // owner (a user with admin_users rows in several tenants) would always operate
  // on their OLDEST membership instead of the tenant they are actually viewing
  // (e.g. editing the wrong restaurant's settings). When the header is present
  // and the user is an active member of that tenant, scope to it.
  const tenantSlug = readTenantSlug(await headers()).slug;
  if (tenantSlug) {
    const { data: tenant } = await supabase
      .from('tenants')
      .select('id')
      .eq('slug', tenantSlug)
      .maybeSingle();
    // Audit B23: tout ce bloc se terminait par un refus SAUF quand la ligne
    // `tenants` etait cachee par la RLS (restaurant inactif ou suspendu): on
    // retombait alors sur le repli, et l'ecriture partait sur l'appartenance la
    // plus ancienne, un autre restaurant. Avec un slug, on ne sort d'ici que
    // par un retour scope au tenant du slug ou par un refus.
    if (tenant?.id) {
      const { data: scoped } = await supabase
        .from('admin_users')
        .select('id, tenant_id, postes, permission_overrides')
        .eq('user_id', user.id)
        .eq('tenant_id', tenant.id)
        .eq('is_active', true)
        // SESSION-FALLBACK: `deleted_at` etait filtre par le repli plus bas mais
        // PAS ici. Une appartenance soft-deleted scopait donc encore.
        .is('deleted_at', null)
        .maybeSingle();

      if (scoped) {
        return resolveMembership(supabase, user, scoped, requiredPermission);
      }
    }

    // SESSION-FALLBACK, cas super_admin. Un operateur plateforme n'a en general
    // AUCUNE ligne admin_users sur les tenants clients: le layout admin lui
    // fabrique un owner virtuel sans creer de ligne. Sans cette resolution, il
    // tomberait dans le refus ci-dessous et la console plateforme casserait.
    // Une seule requete: elle etablit le statut ET fournit la ligne dont on a
    // besoin pour `adminUserId`. Seules les appartenances VIVANTES conferent
    // le god mode, un operateur revoque doit le perdre.
    const { data: superRow } = await supabase
      .from('admin_users')
      .select('id, tenant_id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .eq('is_super_admin', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    // Les politiques SELECT de `tenants` cachent un restaurant inactif meme au
    // super_admin (audit B23): son id est alors resolu par la lecture du
    // layout admin (`getTenant`, service_role, voit les inactifs). Import
    // paresseux: ce chemin est rare et `@/lib/cache` tire `next/cache`.
    const superTenantId = superRow
      ? (tenant?.id ?? (await (await import('@/lib/cache')).getTenant(tenantSlug))?.id)
      : undefined;
    if (superRow && superTenantId) {
      // Mode dieu = session de plateforme conforme (voir
      // `verifierSessionPlateforme`): aal2, facteurs approuves, et dernier code
      // de moins de 15 min (fenetre des gestes sensibles de la console). Sans
      // ce controle, un super administrateur SANS facteur, avec son seul mot de
      // passe, operait sur n'importe quel restaurant par les routes API et les
      // Server Actions (audit d'equipe du 2026-11-27, contre-audit du lot 1).
      // La fenetre etait de 12 h : une session volee agissait en proprietaire
      // (remboursements, equipe, exports) 12 h apres le dernier code (audit
      // L2-M1 du 2026-12-13). Ces routes et actions sont les ecritures du
      // restaurant : 15 min, comme le layout admin du proprietaire virtuel.
      const verdict = await verifierSessionPlateforme(supabase, user, {
        recentWithinSeconds: FENETRE_SENSIBLE_SECONDES,
      });
      if (!verdict.ok) throw await authErrorFromRaison(verdict.raison);
      // Audit BLOQUANT (L2-M1): l'acces est inscrit au journal de la
      // plateforme AVANT l'ecriture, une ligne par heure et par restaurant.
      // Journal illisible ou en panne: l'ecriture est refusee. Import
      // paresseux: le client de service n'est tire que sur ce chemin rare.
      const { tracerAccesProprietaireVirtuel } =
        await import('@/lib/auth/trace-proprietaire-virtuel');
      const trace = await tracerAccesProprietaireVirtuel(
        { userId: user.id, email: user.email },
        superTenantId,
        'action',
      );
      if (!trace) {
        throw new AuthError(
          'Le journal de la plateforme est indisponible : action refusée. Réessayez dans un instant.',
          503,
        );
      }
      // Proprietaire virtuel SUR LE TENANT DU HEADER, comme le layout: l'operateur
      // opere bien sur l'etablissement qu'il regarde.
      return resolveMembership(
        supabase,
        user,
        { ...superRow, postes: null, permission_overrides: null },
        requiredPermission,
        superTenantId,
      );
    }

    // SESSION-FALLBACK. Avant, on retombait ici sur l'appartenance la plus
    // ANCIENNE de l'utilisateur. Il n'y avait pas d'elevation cross-tenant,
    // mais un deputy confus: l'action partait en silence sur le mauvais
    // etablissement. Le scenario mesure dans l'audit: un super_admin ouvre
    // /sites/client-b/admin/settings, modifie le nom, le domaine custom ou les
    // taux de TVA, et la modification atterrit sur SON tenant a lui, sans
    // erreur ni alerte. Meme mecanique pour les moyens de paiement, les
    // designs QR, la creation d'etablissement et /api/admin/reset (destructif).
    //
    // Le slug designe un tenant qui existe et dont l'utilisateur n'est pas
    // membre actif: on refuse. Le repli reste reserve au cas ou aucun slug
    // n'accompagne la requete.
    logger.warn('Tenant scope refuse: utilisateur non membre du tenant demande', {
      userId: user.id,
      tenantSlug,
    });
    throw new AuthError('Accès non autorise pour ce tenant', 403);
  }

  // Fallback (no tenant header, or user not a member of the header's tenant):
  // use limit(1).maybeSingle() instead of single() so this helper also works for
  // super_admin users who can have multiple admin_users rows. single() would
  // raise PGRST116 in that case and return a misleading 403.
  const { data: adminUser, error } = await supabase
    .from('admin_users')
    .select('id, tenant_id, postes, permission_overrides')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !adminUser) {
    logger.warn('User has no tenant association', { userId: user.id });
    throw new AuthError('Accès non autorisé - aucun tenant associé', 403);
  }

  return resolveMembership(supabase, user, adminUser, requiredPermission);
}

/**
 * Get the authenticated user and verify they belong to a specific tenant.
 * Use in server actions that receive tenantId from the client but need to
 * verify the user actually has access to that tenant (IDOR prevention).
 *
 * @param clientTenantId - The tenant ID provided by the client
 * @param requiredPermission - Exigence OBLIGATOIRE (voir `PermissionRequirement`) :
 *   un code, plusieurs codes (TOUS exiges), `anyOf` ou `atLeastLimited`. Le
 *   droit decide SEUL : il n'y a plus de liste de roles a cote. Une liste de
 *   roles posee avant le droit annulait en silence les reglages du proprietaire
 *   (un gerant a qui l'on donnait `team.manage` restait refuse).
 *   Pas de valeur par defaut : avant le lot des postes, l'absence d'exigence
 *   voulait dire "proprietaire ou administrateur" ; la rendre facultative
 *   l'aurait ouverte a tout membre. Un geste ouvert a toute l'equipe le dit en
 *   passant `MEMBER_ONLY`.
 * @throws {AuthError} with status 401 if not authenticated
 * @throws {AuthError} with status 403 if user does not belong to the tenant or
 *   lacks the required permission
 */
export async function getAuthenticatedUserForTenant(
  clientTenantId: string,
  requiredPermission: TenantGuardRequirement,
): Promise<AuthenticatedUserWithTenant> {
  const { user, supabase } = await getAuthenticatedUser();

  const { data: adminUser, error } = await supabase
    .from('admin_users')
    .select('id, tenant_id, postes, permission_overrides')
    .eq('user_id', user.id)
    .eq('tenant_id', clientTenantId)
    .eq('is_active', true)
    // Un membre retire (`deleted_at`) ne doit plus agir, meme si sa ligne est
    // restee active. L'index unique garantit une seule ligne vivante.
    .is('deleted_at', null)
    .maybeSingle();

  if (error || !adminUser) {
    logger.warn('User attempted action on unauthorized tenant', {
      userId: user.id,
      attemptedTenantId: clientTenantId,
    });
    throw new AuthError('Accès non autorise pour ce tenant', 403);
  }

  return resolveMembership(supabase, user, adminUser, requiredPermission);
}

/**
 * Double authentification des operations authentifiees: leve 403 si le compte
 * a un facteur verifie et que la session n'est pas aal2 (voir `isMfaSatisfied`).
 * Appelee par `getAuthenticatedUser`, donc par les deux fonctions qui en
 * derivent; les appels directs a `auth.getUser()` l'appellent eux-memes.
 */
async function assertMfaSatisfied(
  supabase: Pick<SupabaseClient, 'auth'>,
  user: Pick<User, 'factors'>,
): Promise<void> {
  if (!(await isMfaLevelSatisfied(supabase, user))) {
    throw new AuthError(MFA_REQUIRED_MESSAGE, 403);
  }
}

/**
 * Custom error class for authentication/authorization failures.
 * Includes HTTP status code for API responses.
 */
/** Le poste du membre n'a pas le droit demande (refus metier, pas une session). */
export const PERMISSION_DENIED_CODE = 'permission_refusee';

export class AuthError extends Error {
  public readonly status: number;
  /** Code stable lisible par les interfaces (ex: `reverification_requise`). */
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Refus 403 d'une session de plateforme. `reverification_requise` porte un
 * code pour que l'interface ouvre la boite de saisie du code; les autres
 * raisons restent le refus habituel de double authentification.
 */
export async function authErrorFromRaison(raison: RaisonRefusPlateforme): Promise<AuthError> {
  const { error, code } = await refusPlateforme(raison);
  return new AuthError(error, 403, code);
}
