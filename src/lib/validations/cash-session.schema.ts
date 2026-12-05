import { z } from 'zod';

/** Montant de caisse en unites mineures entieres (meme plafond que la base). */
export const cashAmountSchema = z.number().int().min(0).max(100_000_000_000);

export const openCashSchema = z.object({
  tenantId: z.string().uuid(),
  /** Absent = fond par defaut. Un autre fond est reserve au gerant (F.7). */
  openingFloat: cashAmountSchema.optional(),
});

export const declareCountSchema = z.object({
  tenantId: z.string().uuid(),
  sessionId: z.string().uuid(),
  amount: cashAmountSchema,
});

export const recountSchema = z.object({
  tenantId: z.string().uuid(),
  sessionId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});

export const closeCashSchema = z.object({
  tenantId: z.string().uuid(),
  sessionId: z.string().uuid(),
  /** Requis seulement si la caisse n'a pas ete comptee. */
  countedAmount: cashAmountSchema.optional(),
  note: z.string().trim().max(500).optional(),
});

export const defaultFloatSchema = z.object({
  tenantId: z.string().uuid(),
  amount: cashAmountSchema,
});

export const sessionRefSchema = z.object({
  tenantId: z.string().uuid(),
  sessionId: z.string().uuid(),
});
