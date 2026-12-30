'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireSuperAdmin } from '@/lib/auth/require-super-admin';
import { AuthError } from '@/lib/auth/get-session';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { ServiceError } from '@/services/errors';
import { createPlatformAdminService } from '@/services/platform-admin.service';
import { createKeepOpenService } from '@/services/keep-open.service';
import { keepOpenSchema } from '@/lib/validations/keep-open.schema';
import {
  tenantActionSchema,
  adminUserActionSchema,
  supportContactSchema,
} from '@/lib/validations/platform-admin.schema';
import { saveSupportContact } from '@/services/platform-settings.service';
import { createPlatformClientService } from '@/services/platform-client.service';
import { createClientSchema } from '@/lib/validations/platform-client.schema';
import {
  adminPasswordResetLinkLimiter,
  envoiAutorisePourCompte,
  libererEnvoi,
  restaurantCreateLimiter,
} from '@/lib/rate-limit';
import { domainVerifySchema } from '@/lib/validations/domain.schema';
import { CACHE_TAG_TENANT_CONFIG, CACHE_TAG_TENANT_DOMAIN } from '@/lib/cache-tags';
import { stripe } from '@/lib/stripe/server';
import { logger } from '@/lib/logger';

/** `code` = `reverification_requise` quand le dernier code TOTP est trop ancien. */
type ActionResponse = { success?: boolean; error?: string; code?: string };
/** `stillClosed`: geste fait, mais l'abonnement ou la suspension le garde ferme. */
type ReopenResponse = ActionResponse & { stillClosed?: boolean };
type ImpersonateResponse = ActionResponse & { slug?: string };

/**
 * Super-admin (god-mode) Command Center actions.
 *
 * Every action: requireSuperAdmin() -> Zod validation -> service_role mutation
 * via the platform service (which writes platform_audit_log) -> cache bust.
 * tenant ids/user ids come from the client but the actor is always the
 * server-verified super-admin, and the service uses the service_role client by
 * design (platform-level, spans tenants).
 */

function toFailure(err: unknown, fallback: string): { error: string; code?: string } {
  if (err instanceof AuthError) return { error: err.message, code: err.code };
  if (err instanceof ServiceError) return { error: err.message };
  logger.error('platform-admin action failed', err);
  return { error: fallback };
}

/**
 * Ecritures de la plateforme: dernier code TOTP de moins de 15 minutes, comme
 * `actionUpdateBetaFeedback` et l'espace d'un restaurant en proprietaire
 * virtuel. Seul `actionImpersonateTenant` reste a la fenetre par defaut (12 h):
 * il n'ecrit qu'une trace et rend une adresse; l'entree dans le restaurant est
 * ensuite gardee et tracee par le layout admin (15 min).
 */
const SENSIBLE = { recentWithinSeconds: FENETRE_SENSIBLE_SECONDES };

/** Bust every tenant-config cache so convive/admin reflect the change at once. */
function bustTenantCaches() {
  // updateTag (et non revalidateTag 'max'): expiration immediate, sinon la
  // premiere visite apres une suspension sert encore la carte en cache.
  updateTag(CACHE_TAG_TENANT_CONFIG);
  updateTag(CACHE_TAG_TENANT_DOMAIN);
  revalidatePath('/admin/tenants');
}

export async function actionSuspendTenant(
  tenantId: string,
  reason?: string,
): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId, reason });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.suspendTenant(
      parsed.data.tenantId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec de la suspension');
  }
}

/**
 * C-083: the platform (super-admin only) sets or removes a tenant's custom
 * domain. Empty text removes it. The domain must also be added to the Vercel
 * project so it actually serves (Vercel > Domains), see 04-REPRISE.md.
 */
export async function actionSetTenantCustomDomain(
  tenantId: string,
  domain: string,
): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsedTenant = tenantActionSchema.safeParse({ tenantId });
    if (!parsedTenant.success) return { error: 'Donnees invalides' };
    const cleaned = domain.trim().toLowerCase();
    if (cleaned) {
      const parsedDomain = domainVerifySchema.safeParse({ domain: cleaned });
      if (!parsedDomain.success) return { error: 'Domaine invalide (exemple: menu.monresto.com)' };
    }

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.setCustomDomain(
      parsedTenant.data.tenantId,
      { userId: user.id, email: user.email },
      cleaned || null,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, "Échec de l'enregistrement du domaine");
  }
}

export async function actionUnsuspendTenant(tenantId: string): Promise<ReopenResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    const { open } = await service.unsuspendTenant(parsed.data.tenantId, {
      userId: user.id,
      email: user.email,
    });
    bustTenantCaches();
    return { success: true, stillClosed: !open };
  } catch (err) {
    return toFailure(err, 'Échec de la réactivation');
  }
}

type KeepOpenResponse = ActionResponse & {
  /** Nouvelle fin d'essai (ISO). */
  until?: string;
};

/** Garde un restaurant ouvert en attendant son paiement. Aucun argent enregistre. */
export async function actionKeepTenantOpen(input: unknown): Promise<KeepOpenResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = keepOpenSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Données invalides' };

    const result = await createKeepOpenService(createAdminClient()).keepOpen(parsed.data, {
      userId: user.id,
      email: user.email,
    });
    bustTenantCaches();
    return { success: true, ...result };
  } catch (err) {
    return toFailure(err, "Le restaurant n'a pas pu être rouvert");
  }
}

export async function actionSoftDeleteTenant(
  tenantId: string,
  reason?: string,
): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId, reason });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.softDeleteTenant(
      parsed.data.tenantId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec de la suppression');
  }
}

export async function actionRestoreTenant(tenantId: string): Promise<ReopenResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    const { open } = await service.restoreTenant(parsed.data.tenantId, {
      userId: user.id,
      email: user.email,
    });
    bustTenantCaches();
    return { success: true, stillClosed: !open };
  } catch (err) {
    return toFailure(err, 'Échec de la restauration');
  }
}

export async function actionBanAdminUser(
  adminUserId: string,
  reason?: string,
): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId, reason });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.banAdminUser(
      parsed.data.adminUserId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec du bannissement');
  }
}

export async function actionUnbanAdminUser(adminUserId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.unbanAdminUser(parsed.data.adminUserId, { userId: user.id, email: user.email });
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec du debannissement');
  }
}

export async function actionSoftDeleteAdminUser(
  adminUserId: string,
  reason?: string,
): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId, reason });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.softDeleteAdminUser(
      parsed.data.adminUserId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec de la suppression du compte');
  }
}

export async function actionRestoreAdminUser(adminUserId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient(), stripe);
    await service.restoreAdminUser(parsed.data.adminUserId, { userId: user.id, email: user.email });
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Échec de la restauration du compte');
  }
}

/**
 * Console button "open this restaurant": records an audit entry and returns the
 * tenant slug. No session is swapped, but the access is NOT read-only: in the
 * restaurant's admin the operator is a virtual OWNER (writes included). That
 * access is gated and traced on its own, whatever the path (console button or
 * direct URL): 15-minute TOTP window and blocking audit for writes, see
 * `getAuthenticatedUserWithTenant` and `trace-proprietaire-virtuel.ts`.
 */
export async function actionImpersonateTenant(tenantId: string): Promise<ImpersonateResponse> {
  try {
    const { user } = await requireSuperAdmin();
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const admin = createAdminClient();
    const service = createPlatformAdminService(admin, stripe);
    await service.recordImpersonation(parsed.data.tenantId, { userId: user.id, email: user.email });

    const { data, error: slugError } = await admin
      .from('tenants')
      .select('slug')
      .eq('id', parsed.data.tenantId)
      .maybeSingle();
    if (slugError) return { error: "Échec de l'accès" };
    return { success: true, slug: data?.slug };
  } catch (err) {
    return toFailure(err, "Échec de l'accès");
  }
}

/** Numero du support affiche sur la page d'aide de tous les restaurants. */
export async function actionUpdateSupportContact(phone: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = supportContactSchema.safeParse({ phone });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Numéro invalide' };
    await saveSupportContact(createAdminClient(), parsed.data.phone, {
      userId: user.id,
      email: user.email,
    });
    revalidatePath('/admin/platform');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Enregistrement impossible');
  }
}

/** Resultat d'une creation ou d'un renvoi de lien d'activation. */
type ActivationLinkResponse = ActionResponse & {
  emailDelivered?: boolean;
  /** Lien pour WhatsApp (D5). Absent si le compte est deja active. */
  activationUrl?: string | null;
  /** Creation seulement: restaurant gele (essai deja consomme par l'adresse). */
  frozen?: boolean;
  /** Creation seulement: faux si l'onboarding n'a pas pu etre pre-rempli. */
  prefillSaved?: boolean;
  /** Creation seulement: faux si le journal manque (renvoi impossible depuis la console). */
  auditSaved?: boolean;
  /** Renvoi seulement: `recovery` quand un lien de mot de passe oublie est parti. */
  mode?: 'activation' | 'recovery';
};

const CREATE_CLIENT_MESSAGES: Record<string, string> = {
  EMAIL_ALREADY_REGISTERED:
    'Cette adresse a déjà un compte ATTABL. Demandez au gérant de se connecter, ou utilisez une autre adresse.',
  RESTAURANT_NAME_TAKEN: 'Ce nom de restaurant est déjà pris. Choisissez-en un autre.',
};

/**
 * Le super administrateur cree un client SANS connaitre son mot de passe: le
 * gerant recoit un lien d'activation de 7 jours (e-mail, ou WhatsApp depuis
 * la console). Geste sensible: code TOTP de moins de 15 min.
 */
export async function actionCreateClient(input: unknown): Promise<ActivationLinkResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    // Cle par operateur: rien ne vient du client.
    const { success: allowed } = await restaurantCreateLimiter.check(
      `plateforme-client:${user.id}`,
    );
    if (!allowed)
      return { error: 'Trop de créations rapprochées. Réessayez dans quelques minutes.' };

    const parsed = createClientSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformClientService(createAdminClient());
    const result = await service.createClient(parsed.data, { userId: user.id, email: user.email });
    revalidatePath('/admin/platform');
    return {
      success: true,
      emailDelivered: result.emailDelivered,
      activationUrl: result.activationUrl,
      frozen: result.frozen,
      prefillSaved: result.prefillSaved,
      auditSaved: result.auditSaved,
    };
  } catch (err) {
    if (err instanceof ServiceError && CREATE_CLIENT_MESSAGES[err.message]) {
      return { error: CREATE_CLIENT_MESSAGES[err.message] };
    }
    return toFailure(err, 'Création du client impossible');
  }
}

/**
 * Renvoi du lien (ancien lien annule). 3 par heure par restaurant, et un
 * envoi par minute au plus.
 */
export async function actionResendActivation(tenantId: string): Promise<ActivationLinkResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const key = `activation:${parsed.data.tenantId}`;
    const { success: allowed } = await adminPasswordResetLinkLimiter.check(key);
    if (!allowed) return { error: "Trois liens envoyés dans l'heure. Réessayez plus tard." };
    if (!(await envoiAutorisePourCompte(key))) {
      return { error: 'Un lien vient de partir. Attendez une minute.' };
    }

    try {
      const service = createPlatformClientService(createAdminClient());
      const result = await service.resendActivation(parsed.data.tenantId, {
        userId: user.id,
        email: user.email,
      });
      revalidatePath('/admin/platform');
      return { success: true, ...result };
    } catch (err) {
      await libererEnvoi(key);
      throw err;
    }
  } catch (err) {
    return toFailure(err, 'Renvoi du lien impossible');
  }
}
