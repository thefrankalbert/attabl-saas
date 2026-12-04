'use server';

import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import { createPaymentService } from '@/services/payment.service';
import { assertTenantServing } from '@/lib/billing/assert-tenant-serving';
import { cancelCompSchema } from '@/lib/validations/qr-order.schema';
import { MONEY_PERMISSIONS } from '@/lib/admin-roles';

/**
 * D9 (audit 2026-12-03): annule un offert de la journee. Le garde applicatif
 * demande l'autorite argent (proprietaire, gerant par defaut); la base exige
 * en plus le POSTE proprietaire ou gerant et la journee de service, et ecrit le
 * journal d'audit dans la meme transaction.
 */
export async function actionCancelComp(
  tenantId: string,
  orderId: string,
  reason: string,
): Promise<{ success: true; cancelled: boolean } | { success: false; error: string }> {
  const parsed = cancelCompSchema.safeParse({ tenantId, orderId, reason });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Donnees invalides' };
  }
  try {
    const { supabase } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      MONEY_PERMISSIONS,
    );
    await assertTenantServing(parsed.data.tenantId);
    const cancelled = await createPaymentService(supabase).cancelComp(
      parsed.data.orderId,
      parsed.data.tenantId,
      parsed.data.reason,
    );
    return { success: true, cancelled };
  } catch (err) {
    if (err instanceof AuthError || err instanceof ServiceError) {
      return { success: false, error: err.message };
    }
    logger.error('actionCancelComp: unexpected error', { err, tenantId, orderId });
    return { success: false, error: 'Erreur interne' };
  }
}
