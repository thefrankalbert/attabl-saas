import { z } from 'zod';
import { ACTIVE_PAYMENT_METHOD_IDS } from '@/lib/payments/methods';
import { paymentReferenceField } from '@/lib/validations/payment-reference.schema';

/**
 * Zod schemas for comp (offert), manager notes, and house accounts (ardoise).
 * Used by the order/house-account server actions. All string bounds match the
 * DB columns; tenant/order/account ids are validated as UUIDs.
 */

export const compOrderSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  reason: z.string().trim().min(1, 'Une raison est requise').max(500),
});

export const orderNoteSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  note: z.string().trim().min(1, 'La note ne peut pas être vide').max(1000),
});

export const houseAccountSchema = z.object({
  name: z.string().trim().min(1, 'Un nom est requis').max(120),
  description: z.string().trim().max(500).optional(),
});

export const attachHouseAccountSchema = z.object({
  orderId: z.string().uuid(),
  accountId: z.string().uuid(),
});

// Moyen reel du reglement (audit PC-01, 2026-12-14): plus de 'cash' en dur. Seuls
// les moyens ACTIFS du registre passent; la regle moyen/reference est jugee par
// le service de solde (meme `paymentReferenceIssue` que l'encaissement d'une commande).
export const settleHouseAccountSchema = z.object({
  accountId: z.string().uuid(),
  method: z.enum(ACTIVE_PAYMENT_METHOD_IDS as [string, ...string[]]),
  reference: paymentReferenceField,
});
