'use server';

import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { logger } from '@/lib/logger';
import { assertTenantServing } from '@/lib/billing/assert-tenant-serving';
import { isFeatureEntitled } from '@/lib/plans/assert-feature';
import { createAdminClient } from '@/lib/supabase/admin';
import { scheduleDestock } from '@/app/api/orders/schedule-destock';
import { ServiceError } from '@/services/errors';
import { createQrOrderService } from '@/services/qr-order.service';
import {
  markQrReprintedSchema,
  rotateTableQrSchema,
  validateQrOrderSchema,
} from '@/lib/validations/qr-order.schema';

type ActionResult =
  { success: true; validated?: boolean; version?: number } | { success: false; error: string };

function toError(err: unknown, action: string): ActionResult {
  if (err instanceof AuthError || err instanceof ServiceError) {
    return { success: false, error: err.message };
  }
  logger.error(`${action}: unexpected error`, { err });
  return { success: false, error: 'Erreur interne' };
}

/**
 * D5: le serveur valide une commande QR "a valider" (droit `orders.take`); la
 * cuisine la recoit. Tenant derive de la session, reverifie par la base.
 */
export async function actionValidateQrOrder(
  tenantId: string,
  orderId: string,
): Promise<ActionResult> {
  const parsed = validateQrOrderSchema.safeParse({ tenantId, orderId });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase, user } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      'orders.take',
    );
    // Restaurant coupe: aucun geste d'ecriture (voir assert-tenant-serving.ts).
    await assertTenantServing(parsed.data.tenantId);
    const validated = await createQrOrderService(supabase).validateQrOrder(
      parsed.data.orderId,
      parsed.data.tenantId,
    );
    // Le stock se deduit quand la commande part reellement en cuisine : a la
    // validation, pas a la creation (une commande refusee ne consomme rien).
    // Meme chemin que la route de commande (role service, non bloquant).
    if (
      validated &&
      (await isFeatureEntitled(supabase, parsed.data.tenantId, 'canAccessInventory'))
    ) {
      scheduleDestock(createAdminClient(), {
        orderId: parsed.data.orderId,
        tenantId: parsed.data.tenantId,
        createdBy: user.id,
        channel: 'convive',
      });
    }
    return { success: true, validated };
  } catch (err) {
    return toError(err, 'actionValidateQrOrder');
  }
}

/**
 * D5: renouvelle le QR d'une table (droit `settings.edit`, celui de la gestion
 * des tables). L'ancien QR imprime ne permet plus de commander sur place.
 */
export async function actionRotateTableQr(
  tenantId: string,
  tableId: string,
): Promise<ActionResult> {
  const parsed = rotateTableQrSchema.safeParse({ tenantId, tableId });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, 'settings.edit');
    await assertTenantServing(parsed.data.tenantId);
    const version = await createQrOrderService(supabase).rotateTableQr(
      parsed.data.tableId,
      parsed.data.tenantId,
    );
    return { success: true, version };
  } catch (err) {
    return toError(err, 'actionRotateTableQr');
  }
}

/**
 * D5: le proprietaire ou le gerant a telecharge ou imprime ses QR signes. Le
 * bandeau de reimpression disparait pour tout le restaurant, sur tous les
 * appareils. Droit `settings.edit` (gestion des tables et des QR), poste
 * proprietaire ou gerant reverifie en base.
 */
export async function actionMarkQrReprinted(tenantId: string): Promise<ActionResult> {
  const parsed = markQrReprintedSchema.safeParse({ tenantId });
  if (!parsed.success) return { success: false, error: 'Donnees invalides' };
  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, 'settings.edit');
    await assertTenantServing(parsed.data.tenantId);
    await createQrOrderService(supabase).markQrReprinted(parsed.data.tenantId);
    return { success: true };
  } catch (err) {
    return toError(err, 'actionMarkQrReprinted');
  }
}
