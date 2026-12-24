'use server';

import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { assertTenantServing, TenantLockedError } from '@/lib/billing/assert-tenant-serving';
import { isFeatureEntitled } from '@/lib/plans/assert-feature';
import {
  savePlanPositionsSchema,
  type PlanPositionChange,
} from '@/lib/validations/table-plan.schema';
import { ServiceError } from '@/services/errors';
import { createTablePlanService } from '@/services/table-plan.service';

/**
 * Enregistre la position des tables d'une zone sur le plan de salle.
 * Droit `settings.edit` et offre avec plan de salle : memes conditions que les
 * autres reglages des tables. La RLS exige le meme droit.
 */
export async function actionSavePlanPositions(
  tenantId: string,
  zoneId: string,
  changes: PlanPositionChange[],
): Promise<{ success?: boolean; error?: string }> {
  const parsed = savePlanPositionsSchema.safeParse({ tenantId, zoneId, changes });
  if (!parsed.success) return { error: 'Invalid input' };

  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, 'settings.edit');
    await assertTenantServing(parsed.data.tenantId);
    if (!(await isFeatureEntitled(supabase, parsed.data.tenantId, 'canAccessTables'))) {
      return { error: "Le plan de salle est réservé à l'offre Pro." };
    }
    await createTablePlanService(supabase).savePositions(
      parsed.data.tenantId,
      parsed.data.zoneId,
      parsed.data.changes,
    );
    return { success: true };
  } catch (err) {
    if (err instanceof TenantLockedError || err instanceof ServiceError) {
      return { error: err.message };
    }
    if (err instanceof AuthError) {
      return { error: err.status === 401 ? 'Non authentifie' : 'Permissions insuffisantes' };
    }
    return { error: 'Server error' };
  }
}
