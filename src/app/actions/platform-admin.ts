'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireSuperAdmin } from '@/lib/auth/require-super-admin';
import { AuthError } from '@/lib/auth/get-session';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { ServiceError } from '@/services/errors';
import { createPlatformAdminService } from '@/services/platform-admin.service';
import {
  tenantActionSchema,
  adminUserActionSchema,
  supportContactSchema,
} from '@/lib/validations/platform-admin.schema';
import { saveSupportContact } from '@/services/platform-settings.service';
import { domainVerifySchema } from '@/lib/validations/domain.schema';
import { CACHE_TAG_TENANT_CONFIG, CACHE_TAG_TENANT_DOMAIN } from '@/lib/cache-tags';
import { logger } from '@/lib/logger';

/** `code` = `reverification_requise` quand le dernier code TOTP est trop ancien. */
type ActionResponse = { success?: boolean; error?: string; code?: string };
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
 * Ecritures de la plateforme: dernier code TOTP de moins de 15 minutes. Seuls
 * `actionImpersonateTenant` (une trace d'audit, que l'adresse directe
 * /sites/<slug>/admin contourne de toute facon) et `actionUpdateBetaFeedback`
 * restent a la fenetre par defaut (12 h).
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

    const service = createPlatformAdminService(createAdminClient());
    await service.suspendTenant(
      parsed.data.tenantId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la suspension');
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

    const service = createPlatformAdminService(createAdminClient());
    await service.setCustomDomain(
      parsedTenant.data.tenantId,
      { userId: user.id, email: user.email },
      cleaned || null,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, "Echec de l'enregistrement du domaine");
  }
}

export async function actionUnsuspendTenant(tenantId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient());
    await service.unsuspendTenant(parsed.data.tenantId, { userId: user.id, email: user.email });
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la réactivation');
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

    const service = createPlatformAdminService(createAdminClient());
    await service.softDeleteTenant(
      parsed.data.tenantId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la suppression');
  }
}

export async function actionRestoreTenant(tenantId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient());
    await service.restoreTenant(parsed.data.tenantId, { userId: user.id, email: user.email });
    bustTenantCaches();
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la restauration');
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

    const service = createPlatformAdminService(createAdminClient());
    await service.banAdminUser(
      parsed.data.adminUserId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec du bannissement');
  }
}

export async function actionUnbanAdminUser(adminUserId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient());
    await service.unbanAdminUser(parsed.data.adminUserId, { userId: user.id, email: user.email });
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec du debannissement');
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

    const service = createPlatformAdminService(createAdminClient());
    await service.softDeleteAdminUser(
      parsed.data.adminUserId,
      { userId: user.id, email: user.email },
      parsed.data.reason,
    );
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la suppression du compte');
  }
}

export async function actionRestoreAdminUser(adminUserId: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = adminUserActionSchema.safeParse({ adminUserId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const service = createPlatformAdminService(createAdminClient());
    await service.restoreAdminUser(parsed.data.adminUserId, { userId: user.id, email: user.email });
    revalidatePath('/admin/tenants');
    return { success: true };
  } catch (err) {
    return toFailure(err, 'Echec de la restauration du compte');
  }
}

/**
 * Read-only impersonation (option A): records an audit entry and returns the
 * tenant slug so the operator can open the tenant storefront. No session is
 * swapped - the operator only views public/storefront data with a logged trail.
 */
export async function actionImpersonateTenant(tenantId: string): Promise<ImpersonateResponse> {
  try {
    const { user } = await requireSuperAdmin();
    const parsed = tenantActionSchema.safeParse({ tenantId });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };

    const admin = createAdminClient();
    const service = createPlatformAdminService(admin);
    await service.recordImpersonation(parsed.data.tenantId, { userId: user.id, email: user.email });

    const { data, error: slugError } = await admin
      .from('tenants')
      .select('slug')
      .eq('id', parsed.data.tenantId)
      .maybeSingle();
    if (slugError) return { error: "Echec de l'acces" };
    return { success: true, slug: data?.slug };
  } catch (err) {
    return toFailure(err, "Echec de l'acces");
  }
}

/** Numero du support affiche sur la page d'aide de tous les restaurants. */
export async function actionUpdateSupportContact(phone: string): Promise<ActionResponse> {
  try {
    const { user } = await requireSuperAdmin(SENSIBLE);
    const parsed = supportContactSchema.safeParse({ phone });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Numero invalide' };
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
