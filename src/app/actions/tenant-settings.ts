'use server';

import { revalidateTag, revalidatePath } from 'next/cache';
import { CACHE_TAG_TENANT_CONFIG, tenantConfigTag } from '@/lib/cache-tags';
import { logger } from '@/lib/logger';
import { getAuthenticatedUserWithTenant, AuthError } from '@/lib/auth/get-session';
import { assertTenantServing } from '@/lib/billing/assert-tenant-serving';
import { updateTenantSettingsSchema } from '@/lib/validations/tenant.schema';
import { detailsForType } from '@/lib/validations/establishment-details.schema';
import { createTenantService } from '@/services/tenant.service';
import { getStorageCleanup } from '@/services/storage-cleanup.service';
import { createAuditService } from '@/services/audit.service';
import { createAdminClient } from '@/lib/supabase/admin';
import { ServiceError } from '@/services/errors';
import { resolveTenantTimezone } from '@/lib/timezones';
import { getTranslations } from 'next-intl/server';

/**
 * Update tenant settings.
 *
 * SECURITY: tenantId is derived from the authenticated user's session
 * to prevent unauthorized cross-tenant modifications (IDOR prevention).
 */
export async function actionUpdateTenantSettings(formData: FormData) {
  const t = await getTranslations('errors');
  try {
    // 1. Authenticate + get tenant from session (NOT from client)
    const { tenantId, supabase, user, postes, levels } =
      await getAuthenticatedUserWithTenant('settings.edit');
    // Coupure du restaurant: modifier les reglages est une ecriture.
    await assertTenantServing(tenantId);

    // Pas de liste de roles en plus de `settings.edit`: elle annulait le droit
    // que le proprietaire accorde dans /settings/permissions. Par defaut seuls
    // le proprietaire et le gerant detiennent `settings.edit` (chef, caissier
    // et serveur non), donc la facturation et le domaine restent proteges.

    // 2. Extract and validate form data with Zod.
    // A field ABSENT from the FormData stays `undefined` so the service leaves
    // it untouched. This makes partial saves (e.g. the custom-domain quick-save)
    // safe: they no longer fall back to defaults that would overwrite unrelated
    // settings. Only `name` + the two colors are always sent by every save path.
    const str = (key: string) => formData.get(key) as string;
    const rawData = {
      name: formData.has('name') ? str('name') : undefined,
      primaryColor: formData.has('primaryColor') ? str('primaryColor') : undefined,
      secondaryColor: formData.has('secondaryColor') ? str('secondaryColor') : undefined,
      description: formData.has('description') ? str('description') : undefined,
      address: formData.has('address') ? str('address') : undefined,
      city: formData.has('city') ? str('city') : undefined,
      country: formData.has('country') ? str('country') : undefined,
      phone: formData.has('phone') ? str('phone') : undefined,
      logoUrl: formData.has('logoUrl') ? str('logoUrl') : undefined,
      notificationSoundId: formData.has('notificationSoundId')
        ? str('notificationSoundId')
        : undefined,
      establishmentType: formData.has('establishmentType') ? str('establishmentType') : undefined,
      teamSize: formData.has('teamSize') ? str('teamSize') : undefined,
      tableCount: formData.has('tableCount') ? Number(str('tableCount')) : undefined,
      // Type-specific details - absent = untouched (a partial save must not wipe them).
      // An unparsable value becomes a non-object so Zod REJECTS it, instead of
      // being read as "absent" and silently skipped.
      establishmentDetails: (() => {
        const raw = formData.get('establishmentDetails') as string | null;
        if (raw === null) return undefined;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return 'invalid';
        }
      })(),
      // Billing fields
      currency: formData.has('currency') ? str('currency') : undefined,
      supportedCurrencies: (() => {
        const raw = formData.get('supportedCurrencies') as string | null;
        if (raw === null) return undefined;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return undefined;
        }
      })(),
      enableTax: formData.has('enableTax') ? str('enableTax') === 'true' : undefined,
      taxRate: formData.has('taxRate') ? Number(str('taxRate')) : undefined,
      enableServiceCharge: formData.has('enableServiceCharge')
        ? str('enableServiceCharge') === 'true'
        : undefined,
      serviceChargeRate: formData.has('serviceChargeRate')
        ? Number(str('serviceChargeRate'))
        : undefined,
      enableCoupons: formData.has('enableCoupons') ? str('enableCoupons') === 'true' : undefined,
      // KDS
      barDisplayEnabled: formData.has('barDisplayEnabled')
        ? str('barDisplayEnabled') === 'true'
        : undefined,
      // Un champ VIDE est une saisie invalide, pas "minuit" : `Number('')` vaut 0,
      // valeur acceptee, et la journee de service passait a 00:00 sans erreur.
      serviceDayStartHour: formData.has('serviceDayStartHour')
        ? str('serviceDayStartHour').trim() === ''
          ? Number.NaN
          : Number(str('serviceDayStartHour'))
        : undefined,
      // Idle timeout: empty string = null (disabled), absent = untouched
      idleTimeoutMinutes: formData.has('idleTimeoutMinutes')
        ? str('idleTimeoutMinutes') === ''
          ? null
          : Number(str('idleTimeoutMinutes'))
        : undefined,
      screenLockMode: formData.has('screenLockMode') ? str('screenLockMode') : undefined,
      qrOrdersRequireValidation: formData.has('qrOrdersRequireValidation')
        ? str('qrOrdersRequireValidation') === 'true'
        : undefined,
      categoryIllustrations: formData.has('categoryIllustrations')
        ? str('categoryIllustrations') === 'true'
        : undefined,
      takeawayOrdersDirectToKitchen: formData.has('takeawayOrdersDirectToKitchen')
        ? str('takeawayOrdersDirectToKitchen') === 'true'
        : undefined,
      // Opening hours - only included when present (a partial save must not reset the map)
      openingHours: (() => {
        const raw = formData.get('openingHours') as string | null;
        if (raw === null) return undefined;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return undefined;
        }
      })(),
      // Custom domain
    };

    const parseResult = updateTenantSettingsSchema.safeParse(rawData);
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message ?? t('invalidData');
      return { success: false, error: firstError };
    }

    // Details of another type than the saved one are dropped (they would stay
    // stored, invisible, after a type change). Settings always sends both.
    const settings = parseResult.data;
    if (settings.establishmentDetails !== undefined && settings.establishmentType !== undefined) {
      settings.establishmentDetails = detailsForType(
        settings.establishmentType,
        settings.establishmentDetails,
      );
    }

    // La journee de service (son heure, et le fuseau deduit du pays) decide de
    // ce que les postes de caisse lisent : la CHANGER demande aussi les
    // rapports d'argent. La base refuse de son cote (declencheur
    // `trg_tenants_journee_de_service`) ; ici le refus a un message clair, et un
    // enregistrement qui ne change ni l'une ni l'autre passe.
    if (
      levels['reports.money'] !== 'full' &&
      (settings.serviceDayStartHour !== undefined || settings.country !== undefined)
    ) {
      const { data: current } = await supabase
        .from('tenants')
        .select('timezone, service_day_start_hour')
        .eq('id', tenantId)
        .maybeSingle();
      const hourChanges =
        settings.serviceDayStartHour !== undefined &&
        settings.serviceDayStartHour !== current?.service_day_start_hour;
      const timezoneChanges =
        settings.country !== undefined &&
        resolveTenantTimezone({ country: settings.country }) !== current?.timezone;
      if (!current || hourChanges || timezoneChanges) {
        return { success: false, error: t('serviceDayForbidden') };
      }
    }

    // 3. Update via service
    const tenantService = createTenantService(supabase);
    const cleanup = getStorageCleanup();
    const previousLogo = settings.logoUrl !== undefined ? await cleanup.logoUrlOf(tenantId) : [];
    await tenantService.updateSettings(tenantId, settings);
    if (settings.logoUrl !== undefined) await cleanup.release(tenantId, previousLogo);

    // Fire-and-forget audit log
    const audit = createAuditService(createAdminClient(), {
      tenantId,
      userId: user.id,
      userEmail: user.email,
      userRole: postes.join('+'),
    });
    audit.log({
      action: 'update',
      entityType: 'setting',
      newData: settings as Record<string, unknown>,
    });

    // 4. Revalidate cached tenant config (scoped to this tenant)
    const { data: tenantSlug } = await supabase
      .from('tenants')
      .select('slug')
      .eq('id', tenantId)
      .single();
    if (tenantSlug?.slug) {
      revalidateTag(tenantConfigTag(tenantSlug.slug), 'max');
      revalidatePath(`/sites/${tenantSlug.slug}`);
      revalidatePath(`/sites/${tenantSlug.slug}/menu`);
    }
    // Also revalidate global tag as fallback for any non-scoped consumers
    revalidateTag(CACHE_TAG_TENANT_CONFIG, 'max');

    return { success: true };
  } catch (error) {
    if (error instanceof AuthError) {
      return { success: false, error: error.message };
    }
    // La base a refuse l'ecriture (aucune ligne touchee, tenant.service.ts):
    // un refus de droit attendu, pas une panne. Message clair, journal en warn.
    if (error instanceof ServiceError && error.code === 'UNAUTHORIZED') {
      logger.warn('Tenant settings update refused by the database', { reason: error.message });
      return { success: false, error: t('settingsForbidden') };
    }

    logger.error('Error updating tenant settings', error);
    return { success: false, error: t('settingsUpdateError') };
  }
}
