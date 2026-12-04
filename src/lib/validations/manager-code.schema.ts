import { z } from 'zod';

/**
 * Code du responsable (lot 3, decision F.1) : 6 chiffres. Les codes trop simples
 * (chiffre repete, suite) sont refuses par la base a l'ecriture
 * (`private.code_valide`) ; ici on ne verifie que la forme.
 */
export const managerCodeSchema = z.string().regex(/^[0-9]{6}$/, 'Le code fait 6 chiffres.');

/** Actes validables par un responsable (meme liste que la base). */
export const managerActSchema = z.enum(['cancel', 'discount', 'refund']);

export const defineMyCodeSchema = z.object({
  tenantId: z.string().uuid(),
  code: managerCodeSchema,
});

export const clearMemberCodeSchema = z.object({
  tenantId: z.string().uuid(),
  adminUserId: z.string().uuid(),
});

export const listApproversSchema = z.object({
  tenantId: z.string().uuid(),
  act: managerActSchema,
});

/**
 * Demande d'autorisation. Une remise vise une commande (offrir) OU un coupon
 * (caisse) ; annuler et rembourser visent toujours une commande ; rembourser
 * porte un montant (unites mineures entieres).
 */
export const requestOverrideSchema = z
  .object({
    tenantId: z.string().uuid(),
    act: managerActSchema,
    approverId: z.string().uuid(),
    code: managerCodeSchema,
    orderId: z.string().uuid().optional(),
    couponId: z.string().uuid().optional(),
    amount: z.number().int().positive().max(100_000_000_000).optional(),
  })
  .refine(
    (v) => (v.act === 'discount' ? !!v.orderId !== !!v.couponId : !!v.orderId && !v.couponId),
    {
      message: 'Commande ou coupon manquant',
    },
  )
  .refine((v) => v.act !== 'refund' || v.amount !== undefined, {
    message: 'Montant du remboursement requis',
  });

/** Identifiant d'autorisation transmis avec le geste. */
export const overrideIdSchema = z.string().uuid();

export type RequestOverrideInput = z.infer<typeof requestOverrideSchema>;
