import { z } from 'zod';

/** Attente d'un paiement (console plateforme): duree en jours, a partir d'aujourd'hui. */
export const KEEP_OPEN_DAYS = [7, 15, 30] as const;
export const KEEP_OPEN_METHODS = [
  'bank_transfer',
  'check',
  'cash',
  'card',
  'mobile_money',
] as const;

export const keepOpenSchema = z.object({
  tenantId: z.uuid({ error: 'Restaurant invalide' }),
  days: z.union(
    KEEP_OPEN_DAYS.map((d) => z.literal(d)),
    { error: 'Durée invalide' },
  ),
  method: z.enum(KEEP_OPEN_METHODS, { error: 'Choisissez le moyen de paiement attendu' }),
  note: z.string().trim().max(500, 'Note trop longue (500 caractères au plus)').optional(),
});

export type KeepOpenFormValues = z.input<typeof keepOpenSchema>;
export type KeepOpenInput = z.output<typeof keepOpenSchema>;
