import { z } from 'zod';
import { MAX_TIP_AMOUNT } from './order.schema';
import { ALL_PAYMENT_METHOD_IDS } from '@/lib/payments/methods';
import { paymentReferenceField } from './payment-reference.schema';
import { cashTenderedField } from '@/lib/validations/cash-tendered.schema';

// Body schema for POST /api/orders/mutations - the single idempotent endpoint
// that carries offline-replayable order mutations (status change, server
// assignment, release). Every variant carries a client_request_id so a replay
// from the durable outbox is deduped server-side.

const clientRequestId = z.string().uuid();

export const orderMutationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('status'),
    client_request_id: clientRequestId,
    orderId: z.string().uuid(),
    // Full status validation is done by actionUpdateOrderStatus; keep this a
    // bounded string so we never forward junk.
    status: z.string().min(1).max(50),
  }),
  z.object({
    type: z.literal('assign'),
    client_request_id: clientRequestId,
    tableId: z.string().uuid(),
    serverId: z.string().uuid(),
  }),
  z.object({
    type: z.literal('release'),
    client_request_id: clientRequestId,
    assignmentId: z.string().uuid(),
  }),
  // OFF-05. L'encaissement d'une commande DEJA OUVERTE (table en cours, panneau
  // impayes) appelait actionMarkOrderPaid en direct, hors du dispositif outbox:
  // une coupure reseau faisait echouer l'encaissement avec un toast rouge alors
  // que le caissier avait deja empoche l'argent, et la table restait ouverte en
  // base. L'idempotence est indispensable ici, markPaid ecrivant dans le grand
  // livre payments.
  z.object({
    type: z.literal('pay'),
    client_request_id: clientRequestId,
    orderId: z.string().uuid(),
    // Meme liste que la contrainte de la base (orders_payment_method_check):
    // un moyen inconnu est refuse ici, avant d'entrer dans la file hors ligne.
    method: z.enum(ALL_PAYMENT_METHOD_IDS as [string, ...string[]]),
    // Numero de reference de la transaction (ordre 2026-12-05). La regle
    // "obligatoire hors especes" est appliquee par actionMarkOrderPaid, qui
    // repond un message clair (422) au lieu d'un "Donnees invalides".
    reference: paymentReferenceField,
    // Unites MINEURES entieres (le pourboire est stocke en minor dans orders).
    // Plafond grossier (devises a 2 decimales); markPaid applique le plafond
    // exact de la devise sur le pourboire obtenu.
    tipMinor: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_TIP_AMOUNT * 100)
      .optional(),
    // Somme remise par le client (especes), unites mineures. Abandonnee si
    // invalide, jamais un refus : une entree hors ligne ancienne n'a pas ce
    // champ et l'outbox ne rejoue pas un 400.
    cashTenderedMinor: cashTenderedField,
    // Montant que l'ecran a fait payer. Absent d'une entree mise en file avant.
    expectedMinor: z.number().int().nonnegative().optional(),
  }),
  // OFF-12. Les actions AU NIVEAU ARTICLE de l'ecran cuisine passaient en direct,
  // hors outbox. Un cuisinier qui marque 14 articles "prets" pendant une coupure
  // recoltait 14 erreurs rouges et perdait tout son travail, alors que le meme
  // geste au niveau COMMANDE etait deja durable. Meme dispositif, meme
  // idempotence: le rejeu porte la meme cle et le serveur deduplique.
  z.object({
    type: z.literal('item_status'),
    client_request_id: clientRequestId,
    orderId: z.string().uuid(),
    // Borne haute alignee sur une commande realiste; la validation fine est
    // faite par updateItemStatusSchema cote action.
    itemIds: z.array(z.string().uuid()).min(1).max(200),
    status: z.string().min(1).max(50),
  }),
  z.object({
    type: z.literal('course_held'),
    client_request_id: clientRequestId,
    orderId: z.string().uuid(),
    course: z.string().min(1).max(50),
    held: z.boolean(),
  }),
]);

export type OrderMutationInput = z.infer<typeof orderMutationSchema>;
