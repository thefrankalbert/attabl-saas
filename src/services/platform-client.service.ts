import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { isEmailAlreadyRegisteredAuthError } from '@/lib/auth/is-email-already-registered';
import {
  ACTIVATION_NONCE_KEY,
  newActivationNonce,
  signActivationToken,
  verifyActivationToken,
} from '@/lib/auth/activation-token';
import { buildActivationUrl } from '@/lib/invite-whatsapp';
import { maskEmail } from '@/lib/auth/mask-email';
import { resolveTenantTimezone } from '@/lib/timezones';
import type { CreateClientInput } from '@/lib/validations/platform-client.schema';
import { onboardingSaveSchema } from '@/lib/validations/onboarding.schema';
import { oldStepToPhaseScreen } from '@/components/onboarding/onboarding-steps';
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

/**
 * Etape du brouillon d'onboarding prepare pour le gerant: la premiere que
 * l'onboarding reel enregistre (`onboardingSaveSchema`: 1 a 6, comme la
 * contrainte CHECK `onboarding_progress_step_check`; 0 = accueil, sans ligne).
 */
export const ACTIVATION_DRAFT_STEP = 1;

/**
 * Ecran d'entree d'une inscription ordinaire (pas de ligne = etape 0 =
 * accueil). L'onboarding reprend a `_phase`/`_subScreen` du brouillon quand
 * ils existent, sinon a l'etape: sans eux, l'etape 1 sauterait l'accueil.
 */
const ACTIVATION_ENTRY_SCREEN = oldStepToPhaseScreen(0);

export interface CreateClientResult {
  tenantId: string;
  slug: string;
  /** Restaurant cree gele: cette adresse a deja eu un essai gratuit. */
  frozen: boolean;
  emailDelivered: boolean;
  /** Lien a transmettre (WhatsApp); null si le lien n'a pas pu etre prepare. */
  activationUrl: string | null;
  /** Faux: pays, devise, ville et telephone ne sont pas pre-remplis dans l'onboarding. */
  prefillSaved: boolean;
  /** Faux: journal non ecrit, le renvoi depuis la console sera impossible. */
  auditSaved: boolean;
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
      // Meme garde que l'onboarding (etape 1 a 6): une etape hors bornes
      // echoue ICI, pas en silence sur la contrainte CHECK de la base.
      const draftRow = onboardingSaveSchema.parse({
        step: ACTIVATION_DRAFT_STEP,
        data: {
          city: input.city,
          country: input.country,
          countryConfirmed: true,
          currency: input.currency,
          ...(input.phone ? { phone: input.phone } : {}),
          _phase: ACTIVATION_ENTRY_SCREEN.phase,
          _subScreen: ACTIVATION_ENTRY_SCREEN.subScreen,
        },
      });
      const { error: draftError } = await admin.from('onboarding_progress').upsert(
        {
          tenant_id: tenant.tenantId,
          step: draftRow.step,
          completed: false,
          draft: draftRow.data,
        },
        { onConflict: 'tenant_id' },
      );
      // Sans brouillon, l'onboarding redemande le pays et la devise: le super admin
      // doit le savoir (avertissement dans la reponse), jamais en silence.
      const prefillSaved = !draftError;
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

      // Le renvoi et le badge "en attente" retrouvent le gerant par CETTE
      // ligne: si elle manque, le super admin doit le savoir (garder le lien).
      const auditSaved = await recordPlatformAudit(admin, actor, {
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
          prefillSaved,
        },
      });
      if (!auditSaved) {
        logger.error(
          'Creation client: journal create_client non ecrit, renvoi impossible',
          undefined,
          {
            tenantId: tenant.tenantId,
          },
        );
      }

      return {
        tenantId: tenant.tenantId,
        slug: tenant.slug,
        frozen,
        emailDelivered,
        activationUrl,
        prefillSaved,
        auditSaved,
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
        .select('name, deleted_at')
        .eq('id', tenantId)
        .maybeSingle();
      const tenantInfo = tenantRow as { name?: string; deleted_at?: string | null } | null;
      // Restaurant supprime (corbeille) ou introuvable: aucun lien ne part.
      if (!tenantInfo || tenantInfo.deleted_at) {
        throw new ServiceError('Ce restaurant est supprimé', 'NOT_FOUND');
      }
      const restaurantName = tenantInfo.name ?? 'votre restaurant';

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
    async finishActivation(
      userId: string,
      email: string,
      request: { ipAddress: string; userAgent: string },
    ): Promise<void> {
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
          // Memes champs que `user_sessions` (ip_address, user_agent): qui a
          // active, gerant ou detenteur du lien, se lit apres coup.
          metadata: {
            ownerUserId: userId,
            ip_address: request.ipAddress,
            user_agent: request.userAgent.slice(0, 512),
          },
        },
      );
    },

    /**
     * Compte en cours d'activation, pour l'afficher AVANT le choix du mot de
     * passe: adresse MASQUEE et nom du restaurant. Lu cote serveur pour le
     * compte de la session (jamais depuis l'URL).
     */
    async activationAccount(
      userId: string,
      email: string,
    ): Promise<{ maskedEmail: string; restaurantName: string | null }> {
      const { data: membership } = await admin
        .from('admin_users')
        .select('tenant:tenants(name)')
        .eq('user_id', userId)
        .contains('postes', ['owner'])
        .limit(1)
        .maybeSingle();
      const tenant = (membership as { tenant?: { name?: string } | null } | null)?.tenant;
      return { maskedEmail: maskEmail(email), restaurantName: tenant?.name ?? null };
    },
  };
}

export type PlatformClientService = ReturnType<typeof createPlatformClientService>;

/**
 * Plafond de la console: au plus 20 comptes verifies par affichage, 5 appels
 * Auth admin a la fois. Au-dela, les activations en attente les plus
 * anciennes n'ont pas de badge et `truncated` le signale a la console.
 */
const PENDING_CAP = 20;
const PENDING_CONCURRENCY = 5;
/** Lignes du journal lues (une requete): creations, renvois, activations. */
const PENDING_LOG_ROWS = 500;

export interface PendingActivations {
  /** tenantId -> date ISO du dernier lien envoye. */
  pending: Record<string, string>;
  /** Vrai si plus de PENDING_CAP restaurants restaient a verifier. */
  truncated: boolean;
}

/**
 * Restaurants crees par la console dont le gerant n'a pas encore active son
 * compte. Le journal ecarte d'abord ceux deja actives (`client_activated`);
 * seuls les restants sont verifies dans Auth, en lots bornes.
 */
export async function loadPendingActivations(admin: SupabaseClient): Promise<PendingActivations> {
  const { data, error } = await admin
    .from('platform_audit_log')
    .select('action, target_id, metadata, created_at')
    .in('action', ['create_client', 'resend_activation', 'client_activated'])
    .order('created_at', { ascending: false })
    .limit(PENDING_LOG_ROWS);
  if (error) throw new ServiceError('Lecture du journal impossible', 'INTERNAL', error);

  const rows = (data ?? []) as {
    action: string;
    target_id: string | null;
    metadata: { ownerUserId?: unknown } | null;
    created_at: string;
  }[];
  const activated = new Set(
    rows.filter((r) => r.action === 'client_activated').map((r) => r.target_id),
  );
  const latest = new Map<string, { ownerUserId: string; sentAt: string }>();
  for (const row of rows) {
    const ownerUserId = row.metadata?.ownerUserId;
    if (row.action === 'client_activated' || !row.target_id) continue;
    if (activated.has(row.target_id) || latest.has(row.target_id)) continue;
    if (typeof ownerUserId !== 'string') continue;
    latest.set(row.target_id, { ownerUserId, sentAt: row.created_at });
  }

  const candidates = [...latest].slice(0, PENDING_CAP);
  const pending: Record<string, string> = {};
  for (let i = 0; i < candidates.length; i += PENDING_CONCURRENCY) {
    await Promise.all(
      candidates
        .slice(i, i + PENDING_CONCURRENCY)
        .map(async ([tenantId, { ownerUserId, sentAt }]) => {
          const { data: found, error: userError } = await admin.auth.admin.getUserById(ownerUserId);
          // Le journal prouve deja l'origine console: l'adresse non confirmee
          // suffit (un lien jamais prepare, sans nonce, garde son bouton de renvoi).
          if (!userError && found?.user && !found.user.email_confirmed_at) {
            pending[tenantId] = sentAt;
          }
        }),
    );
  }
  return { pending, truncated: latest.size > PENDING_CAP };
}
