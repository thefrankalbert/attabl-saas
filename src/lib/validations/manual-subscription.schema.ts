import { z } from 'zod';

/**
 * Activation manuelle d'un abonnement par le super administrateur (paiement
 * recu hors Orange Money automatique : especes, virement, autre mobile money).
 * Memes limites que la table `subscription_mm_payments` (migration
 * 20270102090000) : la base refuserait de toute facon ce que ce schema laisse
 * passer, mais l'erreur serait illisible.
 */
export const MANUAL_PLANS = ['starter', 'pro', 'business'] as const;
/** 12 mois = annuel ; les autres durees restent mensuelles (pricing-data). */
export const MANUAL_MONTHS = [1, 3, 6, 12] as const;
export const MANUAL_CURRENCIES = ['XOF', 'XAF', 'EUR', 'USD'] as const;
export const MANUAL_METHODS = ['cash', 'bank_transfer', 'check', 'mobile_money', 'other'] as const;

const noTags = (v: string) => !/[<>]/.test(v);

export const manualActivationSchema = z.object({
  tenantId: z.uuid({ error: 'Restaurant invalide' }),
  plan: z.enum(MANUAL_PLANS, { error: 'Choisissez la formule payée' }),
  months: z.coerce
    .number()
    .int()
    .refine((m) => (MANUAL_MONTHS as readonly number[]).includes(m), 'Durée invalide'),
  /** Unites mineures (BIGINT) : FCFA entiers, centimes pour EUR/USD. */
  amount: z.coerce
    .number({ error: 'Montant invalide' })
    .int('Montant entier attendu')
    .positive('Le montant doit être supérieur à 0')
    .max(Number.MAX_SAFE_INTEGER, 'Montant trop grand'),
  currency: z.enum(MANUAL_CURRENCIES, { error: 'Devise invalide' }),
  method: z.enum(MANUAL_METHODS, { error: 'Choisissez le moyen de paiement reçu' }),
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9._-]{6,40}$/, '6 à 40 caractères : lettres, chiffres, point, tiret'),
  note: z
    .string()
    .trim()
    .max(500, 'Note trop longue (500 caractères au plus)')
    .refine(noTags, 'La note ne peut pas contenir < ou >')
    .optional(),
});

export type ManualActivationFormValues = z.input<typeof manualActivationSchema>;
export type ManualActivationInput = z.output<typeof manualActivationSchema>;

export const manualHistorySchema = z.uuid();
