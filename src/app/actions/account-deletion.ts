'use server';

import { isMfaSatisfied } from '@/lib/auth/mfa-assurance';
import { headers } from 'next/headers';
import { revalidateTag } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { stripe } from '@/lib/stripe/server';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { redirectToLoginAfterAccountDeletion } from '@/lib/auth/redirect-to-main';
import { adminResetLimiter } from '@/lib/rate-limit';
import { CACHE_TAG_TENANT_DOMAIN, tenantConfigTag } from '@/lib/cache-tags';
import { webAccountDeletionSchema } from '@/lib/validations/account-deletion.schema';
import { verifyAccountPassword } from '@/lib/auth/verify-account-password';
import {
  accountDeletionErrorCode,
  createAccountDeletionService,
  type AccountDeletionErrorCode,
} from '@/services/account-deletion.service';
import { ServiceError } from '@/services/errors';
import { logger } from '@/lib/logger';
import type { SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Suppression de compte depuis l'application (Apple 5.1.1(v)).
 *
 * L'identite vient de `auth.getUser()`. Pour le proprietaire, le restaurant vient
 * du slug pose par le middleware (`x-tenant-slug`, jamais l'indice deduit du
 * Referer) et son role de la ligne `admin_users` lue par le service. Le chemin
 * du personnel porte sur le compte entier: il n'a besoin d'aucun restaurant, ce
 * qui le rend utilisable depuis /unauthorized (restaurant gele). Le client
 * n'envoie que le texte de confirmation.
 *
 * Aucune garde de coupure (`assertTenantServing`): un restaurant gele ou impaye
 * doit toujours pouvoir partir.
 *
 * Le client ne recoit qu'un code d'erreur, traduit cote interface: aucun detail
 * interne ne sort.
 *
 * Audit securite du 2026-12-13 (L2-B6): une tablette de caisse laissee ouverte
 * sur le compte du proprietaire ne doit pas suffire a fermer le restaurant. La
 * personne prouve qu'elle est bien titulaire du compte: son mot de passe,
 * verifie comme au deverrouillage de l'ecran (`verifyAccountPassword`), ou,
 * pour un compte ouvert par Google (sans mot de passe), une connexion de moins
 * de 10 minutes.
 */

/** Codes propres au formulaire web, en plus de ceux du service. */
type WebAccountDeletionErrorCode =
  AccountDeletionErrorCode | 'wrongPassword' | 'captchaFailed' | 'reauthRequired';

/** En cas de succes, l'action ne rend rien: elle redirige vers /login?deleted=true. */
type AccountDeletionResult = { success: false; error: WebAccountDeletionErrorCode };

/** Delai maximal depuis la derniere connexion d'un compte sans mot de passe. */
const CONNEXION_RECENTE_SECONDES = 10 * 60;

/** Le compte a un mot de passe (fournisseur `email`) et une adresse pour le verifier. */
function aUnMotDePasse(user: User): user is User & { email: string } {
  if (!user.email) return false;
  const providers: unknown = user.app_metadata?.providers;
  if (Array.isArray(providers)) return providers.includes('email');
  return user.app_metadata?.provider === 'email';
}

/** Rend `null` si l'identite est prouvee, sinon le code d'erreur a montrer. */
async function prouverIdentite(
  supabase: SupabaseClient,
  user: User,
  saisie: { password?: string; captchaToken?: string },
): Promise<WebAccountDeletionErrorCode | null> {
  if (aUnMotDePasse(user)) {
    if (!saisie.password) return 'wrongPassword';
    const check = await verifyAccountPassword({
      email: user.email,
      password: saisie.password,
      captchaToken: saisie.captchaToken,
    });
    if (check.ok) {
      if (check.signOutError) {
        logger.warn('Suppression de compte: session de test non revoquee', check.signOutError);
      }
      return null;
    }
    if (check.code === 'invalid_credentials') return 'wrongPassword';
    if (check.code === 'captcha_failed') return 'captchaFailed';
    logger.error('Suppression de compte: verification du mot de passe en echec', check.cause, {
      userId: user.id,
    });
    return 'failed';
  }

  // Compte sans mot de passe (Google): la date de connexion vient du jeton
  // verifie (`amr`), jamais du client.
  const { data } = await supabase.auth.getClaims();
  const amr: unknown = data?.claims?.amr;
  const maintenant = Math.floor(Date.now() / 1000);
  const recente =
    Array.isArray(amr) &&
    amr.some(
      (e: unknown) =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as { timestamp?: unknown }).timestamp === 'number' &&
        maintenant - (e as { timestamp: number }).timestamp <= CONNEXION_RECENTE_SECONDES,
    );
  return recente ? null : 'reauthRequired';
}

async function run(input: unknown, kind: 'owner' | 'staff'): Promise<AccountDeletionResult> {
  const parsed = webAccountDeletionSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid' };

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return { success: false, error: 'forbidden' };
  if (!(await isMfaSatisfied(supabase, user))) return { success: false, error: 'forbidden' };

  const { slug, trusted } = readTenantSlug(await headers());
  if (kind === 'owner' && (!slug || !trusted)) return { success: false, error: 'forbidden' };

  // Compartiment destructif et fail-closed, cle par COMPTE: 3 essais par heure.
  const { success: allowed } = await adminResetLimiter.check(`account-deletion:${user.id}`);
  if (!allowed) return { success: false, error: 'rateLimited' };

  // Apres le limiteur: 3 essais de mot de passe par heure au plus.
  const refus = await prouverIdentite(supabase, user, parsed.data);
  if (refus) return { success: false, error: refus };

  const service = createAccountDeletionService({ admin: createAdminClient(), stripe });

  try {
    if (kind === 'owner' && slug) {
      await service.closeOwnerRestaurant({
        userId: user.id,
        tenantSlug: slug,
        confirmation: parsed.data.confirmation,
        channel: 'web',
      });
      // Le restaurant disparait des caches de resolution: les autres membres
      // encore connectes sont renvoyes a la connexion.
      revalidateTag(tenantConfigTag(slug), 'max');
      revalidateTag(CACHE_TAG_TENANT_DOMAIN, 'max');
    } else if (kind === 'staff') {
      await service.deleteStaffAccount({
        userId: user.id,
        confirmation: parsed.data.confirmation,
        channel: 'web',
      });
    }
  } catch (err) {
    if (!(err instanceof ServiceError)) {
      logger.error('Suppression de compte: erreur inattendue', err, { userId: user.id, kind });
    }
    return { success: false, error: accountDeletionErrorCode(err) };
  }

  // Deconnexion de CET appareil. Un compte efface ne peut deja plus se
  // reconnecter; un proprietaire d'autres restaurants garde ses autres sessions.
  const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
  if (signOutError) {
    logger.warn('Suppression de compte: deconnexion locale incomplete', {
      userId: user.id,
      error: signOutError.message,
    });
  }
  // Redirection serveur (hors du try: elle leve NEXT_REDIRECT). Le nettoyage
  // local de l'appareil est fait par la page de connexion (?deleted=true).
  redirectToLoginAfterAccountDeletion();
}

/** Le proprietaire ferme son restaurant courant (et seulement celui-la). */
export async function actionDeleteOwnerAccount(input: unknown): Promise<AccountDeletionResult> {
  return run(input, 'owner');
}

/** Un membre du personnel supprime son propre compte, dans tous les restaurants. */
export async function actionDeleteStaffAccount(input: unknown): Promise<AccountDeletionResult> {
  return run(input, 'staff');
}
