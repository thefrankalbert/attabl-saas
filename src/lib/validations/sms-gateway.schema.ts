import { z } from 'zod';

/**
 * Corps des webhooks de l'application SMS Gateway for Android
 * (capcom6/android-sms-gateway). Seuls les champs utiles sont lus ; le reste
 * est ignore. `sender` remplace `phoneNumber` (deprecie) dans les versions
 * recentes : on accepte les deux.
 */
const smsReceived = z.object({
  messageId: z.string().max(200).optional(),
  message: z.string().max(2000),
  sender: z.string().max(100).optional(),
  phoneNumber: z.string().max(100).optional(),
  receivedAt: z.string().max(60).optional(),
  /** Emplacement de la carte SIM qui a recu le SMS (1, 2...). */
  simNumber: z.number().int().min(0).max(10).optional(),
});

export type SmsGatewayMessage = z.infer<typeof smsReceived>;

export const smsGatewayWebhookSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('sms:received'),
    deviceId: z.string().min(1).max(100),
    payload: smsReceived,
  }),
  z.object({
    event: z.literal('sms:batch:received'),
    deviceId: z.string().min(1).max(100),
    payload: z.object({ messages: z.array(smsReceived).max(50) }),
  }),
  z.object({
    event: z.literal('system:ping'),
    deviceId: z.string().min(1).max(100),
  }),
]);

export type SmsGatewayWebhook = z.infer<typeof smsGatewayWebhookSchema>;

/** Declaration d'un paiement d'abonnement par le restaurant. */
export const mobileMoneyDeclareSchema = z.object({
  plan: z.enum(['starter', 'pro', 'business']),
  billingInterval: z.enum(['monthly', 'yearly']),
  transactionRef: z.string().trim().min(6).max(60),
  /** Numero Orange Money d'ou le paiement est parti. */
  payerPhone: z.string().trim().min(8).max(25),
});

/** Decision du super administrateur sur une exception. */
export const mobileMoneyDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    paymentId: z.uuid(),
    decision: z.literal('confirm'),
    receivedAmount: z.number().int().positive().max(100_000_000),
    reason: z.string().trim().max(200).optional(),
    /** Autres numeros de transaction d'un paiement fait en plusieurs envois. */
    extraTransactionRefs: z.array(z.string().trim().min(6).max(60)).max(5).optional(),
  }),
  z.object({
    paymentId: z.uuid(),
    decision: z.literal('refuse'),
    reason: z.string().trim().min(1).max(200),
  }),
]);

/** Solde reel du compte Orange Money d'ATTABL, saisi par le super administrateur. */
export const mobileMoneyBalanceSchema = z.object({
  deviceId: z.string().min(1).max(100),
  /** En centimes de FCFA (le solde Orange Money a deux decimales). */
  balanceCents: z.number().int().min(0).max(1_000_000_000_000),
});
