import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import {
  pendingPasswordStep,
  PASSWORD_RESET_REQUIRED_CODE,
  PASSWORD_RESET_REQUIRED_MESSAGE,
} from '@/lib/auth/password-step';
import { refusDEtat, type RefusDEtat } from './tenant-billing-state';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveMemberLevels } from '@/lib/auth/member-rights';
import { toPermissionMap, toPostes } from '@/lib/permissions';

type CheckoutTenantRow = {
  tenant_id: string;
  tenants: {
    name: string;
    /** Fuseau du restaurant, pour la date de fin d'essai affichee. */
    country?: string | null;
    stripe_customer_id: string | null;
    stripe_subscription_id: string | null;
    trial_ends_at: string | null;
    subscription_status: string | null;
    suspended_at: string | null;
    deleted_at: string | null;
  } | null;
};

/**
 * Code stable de chaque refus, pour que la page de paiement explique la cause
 * au lieu d'un message generique, et que les journaux la nomment.
 */
export type CheckoutTenantRefusCode =
  | 'UNAUTHENTICATED'
  | typeof MFA_REQUIRED_CODE
  | typeof PASSWORD_RESET_REQUIRED_CODE
  | 'NO_EMAIL'
  | 'NOT_FOUND'
  | 'NO_ACCESS'
  | 'NOT_OWNER'
  | 'TENANT_SUSPENDED'
  | 'TENANT_AMBIGU';

export type ResolveCheckoutTenantResult =
  | { ok: true; userId: string; email: string; tenant: CheckoutTenantRow }
  | {
      ok: false;
      status: 401 | 403 | 404 | 400 | 409;
      error: string;
      code: CheckoutTenantRefusCode;
    };

const COLONNES_FACTURATION =
  'tenant_id, tenants(name, country, stripe_customer_id, stripe_subscription_id, trial_ends_at, subscription_status, suspended_at, deleted_at)';

const COLONNES_DROITS = 'postes, permission_overrides';

/**
 * Refus si le membre n'a pas le droit d'engager une depense pour le
 * restaurant: `billing.manage` EN ENTIER (le niveau borne du gerant ne fait
 * que voir les factures). UNE seule definition, appelee sur les DEUX branches:
 * la premiere version ne la posait que sur la branche avec cible, et un employe
 * dont le compte n'a qu'un seul restaurant pouvait ouvrir une caisse. C'est
 * exactement la divergence que ce fichier est cense tuer.
 */
async function refusDeDroit(
  admin: SupabaseClient,
  tenantId: string,
  membre: { postes?: unknown; permission_overrides?: unknown },
): Promise<ResolveCheckoutTenantResult | null> {
  const levels = await resolveMemberLevels(admin, tenantId, {
    postes: toPostes(membre.postes),
    permission_overrides: toPermissionMap(membre.permission_overrides),
  });
  if (levels['billing.manage'] === 'full') return null;
  return {
    ok: false,
    status: 403,
    error: 'Seul le propriétaire peut souscrire un abonnement.',
    code: 'NOT_OWNER',
  };
}

/** Refus d'etat (ferme ou suspendu) complete de son code stable. */
function avecCodeDEtat(refus: RefusDEtat): ResolveCheckoutTenantResult {
  return { ...refus, code: refus.status === 409 ? 'TENANT_SUSPENDED' : 'NOT_FOUND' };
}

function aplatirTenant(brut: unknown): CheckoutTenantRow['tenants'] {
  const valeur = Array.isArray(brut) ? (brut[0] ?? null) : brut;
  return valeur as CheckoutTenantRow['tenants'];
}

/**
 * Quel restaurant la caisse doit-elle facturer ?
 *
 * LE DEFAUT QUE CE FICHIER CORRIGE. La resolution prenait la PLUS ANCIENNE
 * ligne `admin_users` de l'utilisateur (`order created_at asc` + `limit 1`),
 * sans jamais regarder quel restaurant il consultait. Un proprietaire de
 * plusieurs etablissements ne pouvait donc abonner que le premier: le second
 * etait INABONNABLE, et le paiement partait sur le mauvais restaurant. Defaut
 * de revenu, pas d'affichage.
 *
 * POURQUOI UN SLUG VENU DU CLIENT EST ACCEPTABLE ICI. La regle du depot
 * interdit de FAIRE CONFIANCE a un tenant envoye par le client - pas de le
 * recevoir. Le slug sert a designer la cible; l'autorisation vient ensuite
 * d'une vérification serveur: l'utilisateur doit avoir une ligne `admin_users`
 * ACTIVE sur ce restaurant, avec le droit d'engager la depense. Sans cette
 * verification ce serait une IDOR; avec elle, c'est le meme schema que
 * `/api/update-subscription`.
 *
 * ATTENTION: la lecture se fait avec le client service_role (le RLS ne protege
 * donc rien ici). La verification d'appartenance n'est pas une ceinture de
 * securite supplementaire, c'est LA seule.
 *
 * @param tenantSlug Restaurant cible. Absent: voir la regle de non-ambiguite
 *   ci-dessous (un seul restaurant -> celui-la; plusieurs -> refus explicite,
 *   jamais un choix arbitraire).
 */
export async function resolveCheckoutTenant(options?: {
  tenantSlug?: string | null;
  /**
   * Ne pas refuser un restaurant suspendu. Reserve a la CONFIRMATION d'un
   * paiement deja fait: l'argent est pris, le refuser ici ne ferait que
   * contredire le webhook, qui l'enregistre de toute facon. Les routes qui
   * OUVRENT un paiement ne le passent jamais.
   */
  allowSuspended?: boolean;
}): Promise<ResolveCheckoutTenantResult> {
  const allowSuspended = options?.allowSuspended ?? false;
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, status: 401, error: 'Non authentifie', code: 'UNAUTHENTICATED' };
  }

  if (pendingPasswordStep(user)) {
    return {
      ok: false,
      status: 403,
      error: PASSWORD_RESET_REQUIRED_MESSAGE,
      code: PASSWORD_RESET_REQUIRED_CODE,
    };
  }
  if (!(await isMfaSatisfied(supabase, user))) {
    return { ok: false, status: 403, error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE };
  }

  if (!user.email) {
    return {
      ok: false,
      status: 400,
      error: 'Aucune adresse email associée à ce compte',
      code: 'NO_EMAIL',
    };
  }

  const admin = createAdminClient();
  const slug = options?.tenantSlug?.trim() || null;

  if (slug) {
    const { data: tenant, error: tenantError } = await admin
      .from('tenants')
      .select('id')
      .eq('slug', slug)
      .is('deleted_at', null)
      .maybeSingle();

    if (tenantError || !tenant) {
      return { ok: false, status: 404, error: 'Restaurant non trouve', code: 'NOT_FOUND' };
    }

    // L'autorisation, et non la confiance: appartenance VIVANTE + droit.
    const { data: membre, error: membreError } = await admin
      .from('admin_users')
      .select(`${COLONNES_DROITS}, ${COLONNES_FACTURATION}`)
      .eq('user_id', user.id)
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .maybeSingle();

    if (membreError || !membre) {
      logger.warn("Caisse: restaurant demandé hors des accès de l'utilisateur", {
        userId: user.id,
        tenantId: tenant.id,
      });
      return { ok: false, status: 403, error: 'Accès refuse à ce restaurant', code: 'NO_ACCESS' };
    }

    const refus = await refusDeDroit(admin, tenant.id, membre);
    if (refus) return refus;

    const tenants = aplatirTenant((membre as { tenants?: unknown }).tenants);
    const refusEtat = refusDEtat(tenants, allowSuspended);
    if (refusEtat) return avecCodeDEtat(refusEtat);

    return {
      ok: true,
      userId: user.id,
      email: user.email,
      tenant: { tenant_id: membre.tenant_id as string, tenants },
    };
  }

  // Sans cible explicite: on n'en DEVINE pas une. On lit deux lignes pour
  // savoir s'il y a ambiguite, sans charger toute la liste.
  const { data: membres, error: membresError } = await admin
    .from('admin_users')
    .select(`${COLONNES_DROITS}, ${COLONNES_FACTURATION}`)
    .eq('user_id', user.id)
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(2);

  if (membresError || !membres || membres.length === 0) {
    return {
      ok: false,
      status: 404,
      error: 'Tenant non trouvé pour cet utilisateur',
      code: 'NOT_FOUND',
    };
  }

  if (membres.length > 1) {
    // Choisir le plus ancien ici, c'est facturer le mauvais restaurant en
    // silence. On refuse, et l'appel doit nommer sa cible.
    logger.warn('Caisse: plusieurs restaurants et aucune cible précisée', { userId: user.id });
    return {
      ok: false,
      status: 400,
      error: 'Précisez le restaurant a abonner.',
      code: 'TENANT_AMBIGU',
    };
  }

  const membre = membres[0];
  const refusSansCible = await refusDeDroit(admin, membre.tenant_id as string, membre);
  if (refusSansCible) return refusSansCible;

  const tenants = aplatirTenant((membre as { tenants?: unknown }).tenants);
  const refusEtatSansCible = refusDEtat(tenants, allowSuspended);
  if (refusEtatSansCible) return avecCodeDEtat(refusEtatSansCible);

  return {
    ok: true,
    userId: user.id,
    email: user.email,
    tenant: { tenant_id: membre.tenant_id as string, tenants },
  };
}
