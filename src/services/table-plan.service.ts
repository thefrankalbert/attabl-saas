import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlanPositionChange } from '@/lib/validations/table-plan.schema';
import { ServiceError } from './errors';

export function createTablePlanService(supabase: SupabaseClient) {
  return {
    /** Chaque ecriture est bornee au restaurant ET a la zone verifies. */
    async savePositions(
      tenantId: string,
      zoneId: string,
      changes: PlanPositionChange[],
    ): Promise<void> {
      const results = await Promise.all(
        changes.map(({ tableId, position }) =>
          supabase
            .from('tables')
            .update(
              { plan_x: position?.x ?? null, plan_y: position?.y ?? null },
              { count: 'exact' },
            )
            .eq('id', tableId)
            .eq('tenant_id', tenantId)
            .eq('zone_id', zoneId),
        ),
      );
      const failed = results.find((r) => r.error);
      if (failed) throw new ServiceError('Erreur enregistrement du plan', 'INTERNAL', failed.error);
      // Une table supprimee entre-temps ne bloque pas les autres ; aucune ecrite = echec.
      if (changes.length > 0 && !results.some((r) => r.count)) {
        throw new ServiceError('Table introuvable', 'NOT_FOUND');
      }
    },
  };
}
