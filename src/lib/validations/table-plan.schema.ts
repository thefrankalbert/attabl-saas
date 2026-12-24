import { z } from 'zod';

/** Bornes de la contrainte `tables_plan_position_check`. */
export const PLAN_POSITION_MAX = 4000;

const coordinate = z.number().int().min(0).max(PLAN_POSITION_MAX);

export const savePlanPositionsSchema = z.object({
  tenantId: z.string().uuid(),
  zoneId: z.string().uuid(),
  changes: z
    .array(
      z.object({
        tableId: z.string().uuid(),
        /** null = retour au placement automatique. */
        position: z.object({ x: coordinate, y: coordinate }).nullable(),
      }),
    )
    .max(200),
});

export type PlanPositionChange = z.infer<typeof savePlanPositionsSchema>['changes'][number];
