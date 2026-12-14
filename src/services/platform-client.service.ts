import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { isEmailAlreadyRegisteredAuthError } from '@/lib/auth/is-email-already-registered';
import {
  newActivationNonce,
  signActivationToken,
  verifyActivationToken,
} from '@/lib/auth/activation-token';
import { buildActivationUrl } from '@/lib/invite-whatsapp';
import { resolveTenantTimezone } from '@/lib/timezones';
import type { CreateClientInput } from '@/lib/validations/platform-client.schema';
import { ServiceError } from './errors';
import { createSignupService } from './signup.service';
import { recordPlatformAudit, type PlatformActor } from './platform-admin.service';
import { sendClientActivationEmail, sendPasswordResetEmail } from './email.service';

/**
 * Creation d'un client par la console super admin, sans connaitre son mot de
 * passe (conception "creation-client-super-admin", sections 3 et 4).
 *
 * 1. Le compte du gerant est cree SANS mot de passe, adresse non confirmee.
 * 2. Le restaurant est cree par le meme code que l'inscription
 *    (`completeOAuthSignup` -> RPC `provision_signup_tenant`, tout ou rien).
 * 3. Le gerant recoit un lien de 7 jours (`#t=<jeton>`); le jeton Supabase
 *    n'est fabrique qu'au clic, puis consomme dans la meme requete.
 *
 * DOIT recevoir le client service_role (operations Auth admin et ecritures
 * de plateforme). L'autorisation (super admin aal2, code recent) est faite par
 * l'appelant.
 */

const ACTIVATION_NONCE_KEY = 'activation_nonce';

export interface CreateClientResult {
  tenantId: string;
  slug: string;
  /** Restaurant cree gele: cette adresse a deja eu un essai gratuit. */
  frozen: boolean;
  emailDelivered: boolean;
  /** Lien a transmettre (WhatsApp); null si le lien n'a pas pu etre prepare. */
  activationUrl: string | null;
}

export interface ResendActivationResult {
  /** `recovery`: compte deja active, un lien de mot de passe oublie est parti. */
  mode: 'activation' | 'recovery';
  emailDelivered: boolean;
  activationUrl: string | null;
}

export type ActivationFailure = 'LIEN_INVALIDE' | 'LIEN_REMPLACE' | 'DEJA_ACTIVE' | 'ERREUR';

export type PrepareActivationResult =
  | { ok: true; userId: string; email: string; tokenHash: string }
  | { ok: false; reason: ActivationFailure };

export interface PlatformClientDeps {
  sendActivationEmail?: typeof sendClientActivationEmail;
  sendRecoveryEmail?: typeof sendPasswordResetEmail;
  now?: () => number;
}

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com';
}

export function createPlatformClientService(admin: SupabaseClient, deps: PlatformClientDeps = {}) {
  const sendActivation = deps.sendActivationEmail ?? sendClientActivationEmail;
  const sendRecovery = deps.sendRecoveryEmail ?? sendPasswordResetEmail;
  const now = deps.now ?? Date.now;

  /**
   * Nouveau nonce dans `app_metadata` (non modifiable par l'utilisateur), puis
   * lien signe. Un nonce plus recent rend tout lien precedent inutilisable.
   */
  async function issueActivationUrl(userId: string): Promise<string | null> {
    const nonce = newActivationNonce();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { [ACTIVATION_NONCE_KEY]: nonce },
    });
    if (error) {
      logger.error('Activation client: nonce non enregistre', error, { userId });
      return null;
    }
    return buildActivationUrl(signActivationToken(userId, nonce, now()), appUrl());
  }

  async function deliver(email: string, restaurantName: string, activationUrl: string | null) {
    if (!activationUrl) return false;
    try {
      return await sendActivation(email, { restaurantName, activationUrl });
    } catch (err) {
      logger.error('Activation client: envoi du courriel en echec', err);
      return false;
    }
  }

  return {
    async createClient(
      input: CreateClientInput,
      actor: PlatformActor,
    ): Promise<CreateClientResult> {
      // 1. Compte SANS mot de passe. GoTrue refuse une adresse deja prise
      //    (toute casse): c'est la detection "adresse deja connue" (D4).
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: input.email,
        email_confirm: false,
        user_metadata: { full_name: input.ownerName },
      });
      if (createError) {
        if (isEmailAlreadyRegisteredAuthError(createError)) {
          throw new ServiceError('EMAIL_ALREADY_REGISTERED', 'CONFLICT', createError);
        }
        logger.error('Creation client: compte refuse par Auth', createError);
        throw new ServiceError('Création du compte impossible', 'INTERNAL', createError);
      }
      const userId = created.user?.id;
      if (!userId) throw new ServiceError('Création du compte impossible', 'INTERNAL');

      // 2. Restaurant + groupe + gerant + salle, en une transaction. Malgre son
      //    nom, `completeOAuthSignup` est le chemin "le compte existe deja".
      let tenant: { tenantId: string; slug: string };
      try {
        tenant = await createSignupService(admin).completeOAuthSignup({
          userId,
          email: input.email,
          restaurantName: input.restaurantName,
          phone: input.phone || undefined,
          plan: input.plan,
        });
      } catch (err) {
        // Compensation: seul le compte cree a l'etape 1 est supprime.
        const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
        if (deleteError) {
          logger.error('Creation client: compte orphelin apres echec du restaurant', deleteError, {
            userId,
          });
        }
        throw err;
      }

      // 3. Champs de l'onboarding, pre-remplis pour le gerant. Une ecriture en
      //    echec ne defait pas le restaurant: le gerant les saisira lui-meme.
      const { data: tenantRow, error: tenantError } = await admin
        .from('tenants')
        .update({
          city: input.city,
          country: input.country,
          timezone: resolveTenantTimezone({ country: input.country }),
          currency: input.currency,
          supported_currencies: [input.currency],
          ...(input.phone ? { phone: input.phone } : {}),
        })
        .eq('id', tenant.tenantId)
        .select('subscription_status')
        .maybeSingle();
      if (tenantError) {
        logger.error('Creation client: complement du restaurant en echec', tenantError, {
          tenantId: tenant.tenantId,
        });
      }
      const { error: ownerError } = await admin
        .from('admin_users')
        .update({ full_name: input.ownerName })
        .eq('tenant_id', tenant.tenantId)
        .eq('user_id', userId);
      if (ownerError) {
        logger.error('Creation client: nom du gerant non ecrit', ownerError, {
          tenantId: tenant.tenantId,
        });
      }
      // Avant la fin de l'onboarding, l'ecran lit pays et devise dans le
      // brouillon (les colonnes portent encore des valeurs par defaut).
      const { error: draftError } = await admin.from('onboarding_progress').upsert(
        {
          tenant_id: tenant.tenantId,
          step: 0,
          completed: false,
          draft: {
            city: input.city,
            country: input.country,
            currency: input.currency,
            ...(input.phone ? { phone: input.phone } : {}),
          },
        },
        { onConflict: 'tenant_id' },
      );
      if (draftError) {
        logger.error('Creation client: brouillon d onboarding non ecrit', draftError, {
          tenantId: tenant.tenantId,
        });
      }

      // 4. Lien d'activation, puis courriel.
      const activationUrl = await issueActivationUrl(userId);
      const emailDelivered = await deliver(input.email, input.restaurantName, activationUrl);
      const frozen =
        (tenantRow as { subscription_status?: string } | null)?.subscription_status === 'frozen';

      await recordPlatformAudit(admin, actor, {
        action: 'create_client',
        targetType: 'tenant',
        targetId: tenant.tenantId,
        targetLabel: input.restaurantName,
        tenantId: tenant.tenantId,
        // Jamais le jeton ni le lien.
        metadata: {
          ownerUserId: userId,
          plan: input.plan,
          country: input.country,
          currency: input.currency,
          emailDelivered,
          frozen,
        },
      });

      return {
        tenantId: tenant.tenantId,
        slug: tenant.slug,
        frozen,
        emailDelivered,
        activationUrl,
      };
    },

    /**
     * Renvoi du lien. Limite aux restaurants crees par la console (ligne
     * `create_client` du journal). Compte deja active: un lien de mot de passe
     * oublie part a la place (le lien n'est alors pas rendu au super admin).
     */
    async resendActivation(
      tenantId: string,
      actor: PlatformActor,
    ): Promise<ResendActivationResult> {
      const { data: origin, error: originError } = await admin
        .from('platform_audit_log')
        .select('metadata')
        .eq('action', 'create_client')
        .eq('target_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (originError) throw new ServiceError('Lecture du journal impossible', 'INTERNAL');
      const ownerUserId = (origin?.metadata as { ownerUserId?: unknown } | null)?.ownerUserId;
      if (typeof ownerUserId !== 'string') {
        throw new ServiceError("Ce restaurant n'a pas été créé depuis la console", 'NOT_FOUND');
      }

      const { data: tenantRow } = await admin
        .from('tenants')
        .select('name')
        .eq('id', tenantId)
        .maybeSingle();
      const restaurantName = (tenantRow as { name?: string } | null)?.name ?? 'votre restaurant';

      const { data: found, error: userError } = await admin.auth.admin.getUserById(ownerUserId);
      const email = found?.user?.email;
      if (userError || !email) {
        throw new ServiceError('Compte du gérant introuvable', 'NOT_FOUND', userError);
      }

      let result: ResendActivationResult;
      if (found.user.email_confirmed_at) {
        const { data: link, error: linkError } = await admin.auth.admin.generateLink({
          type: 'recovery',
          email,
        });
        const hashed = link?.properties?.hashed_token;
        const emailDelivered =
          !linkError && !!hashed
            ? await sendRecovery(email, {
                resetUrl: `${appUrl()}/auth/callback?token_hash=${hashed}&type=recovery`,
              })
            : false;
        result = { mode: 'recovery', emailDelivered, activationUrl: null };
      } else {
        const activationUrl = await issueActivationUrl(ownerUserId);
        const emailDelivered = await deliver(email, restaurantName, activationUrl);
        result = { mode: 'activation', emailDelivered, activationUrl };
      }

      await recordPlatformAudit(admin, actor, {
        action: 'resend_activation',
        targetType: 'tenant',
        targetId: tenantId,
        targetLabel: restaurantName,
        tenantId,
        metadata: { ownerUserId, mode: result.mode, emailDelivered: result.emailDelivered },
      });
      return result;
    },

    /**
     * Clic sur le lien: verifie le jeton et le nonce, puis fabrique un jeton
     * Supabase `invite` que l'appelant consomme AUSSITOT (`verifyOtp`). GoTrue
     * refuse `invite` sur un compte confirme: le lien est a usage unique.
     */
    async prepareActivation(token: string): Promise<PrepareActivationResult> {
      const claims = verifyActivationToken(token, now());
      if (!claims) return { ok: false, reason: 'LIEN_INVALIDE' };

      const { data: found, error: userError } = await admin.auth.admin.getUserById(claims.userId);
      if (userError || !found?.user?.email) return { ok: false, reason: 'LIEN_INVALIDE' };
      if (found.user.email_confirmed_at) return { ok: false, reason: 'DEJA_ACTIVE' };
      const stored = (found.user.app_metadata as Record<string, unknown> | undefined)?.[
        ACTIVATION_NONCE_KEY
      ];
      if (stored !== claims.nonce) return { ok: false, reason: 'LIEN_REMPLACE' };

      const { data: link, error: linkError } = await admin.auth.admin.generateLink({
        type: 'invite',
        email: found.user.email,
      });
      if (linkError) {
        if (isEmailAlreadyRegisteredAuthError(linkError))
          return { ok: false, reason: 'DEJA_ACTIVE' };
        logger.error('Activation client: jeton invite refuse', linkError, {
          userId: claims.userId,
        });
        return { ok: false, reason: 'ERREUR' };
      }
      const tokenHash = link?.properties?.hashed_token;
      if (!tokenHash) return { ok: false, reason: 'ERREUR' };
      return { ok: true, userId: claims.userId, email: found.user.email, tokenHash };
    },

    /** Apres `verifyOtp`: le nonce est efface (le lien ne resservira pas), journal. */
    async finishActivation(userId: string, email: string): Promise<void> {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        app_metadata: { [ACTIVATION_NONCE_KEY]: null },
      });
      if (error) logger.error('Activation client: nonce non efface', error, { userId });

      const { data: membership } = await admin
        .from('admin_users')
        .select('tenant_id')
        .eq('user_id', userId)
        .contains('postes', ['owner'])
        .limit(1)
        .maybeSingle();
      const tenantId = (membership as { tenant_id?: string } | null)?.tenant_id ?? null;
      await recordPlatformAudit(
        admin,
        { userId, email },
        {
          action: 'client_activated',
          targetType: 'tenant',
          targetId: tenantId ?? userId,
          tenantId,
          metadata: { ownerUserId: userId },
        },
      );
    },
  };
}

export type PlatformClientService = ReturnType<typeof createPlatformClientService>;

/** Plafond de lecture de la console (un appel Auth admin par compte). */
const PENDING_SCAN_LIMIT = 50;

/**
 * Restaurants crees par la console dont le gerant n'a pas encore active son
 * compte (adresse non confirmee), avec la date du dernier lien envoye.
 * tenantId -> date ISO. Les plus recents d'abord, borne a 50 comptes.
 */
export async function loadPendingActivations(
  admin: SupabaseClient,
): Promise<Record<string, string>> {
  const { data, error } = await admin
    .from('platform_audit_log')
    .select('action, target_id, metadata, created_at')
    .in('action', ['create_client', 'resend_activation'])
    .order('created_at', { ascending: false })
    .limit(PENDING_SCAN_LIMIT * 4);
  if (error) throw new ServiceError('Lecture du journal impossible', 'INTERNAL', error);

  const latest = new Map<string, { ownerUserId: string; sentAt: string }>();
  for (const row of (data ?? []) as {
    target_id: string | null;
    metadata: { ownerUserId?: unknown } | null;
    created_at: string;
  }[]) {
    const ownerUserId = row.metadata?.ownerUserId;
    if (!row.target_id || typeof ownerUserId !== 'string' || latest.has(row.target_id)) continue;
    latest.set(row.target_id, { ownerUserId, sentAt: row.created_at });
    if (latest.size >= PENDING_SCAN_LIMIT) break;
  }

  const pending: Record<string, string> = {};
  await Promise.all(
    [...latest].map(async ([tenantId, { ownerUserId, sentAt }]) => {
      const { data: found, error: userError } = await admin.auth.admin.getUserById(ownerUserId);
      if (userError || !found?.user) return;
      if (!found.user.email_confirmed_at) pending[tenantId] = sentAt;
    }),
  );
  return pending;
}
