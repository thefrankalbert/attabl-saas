'use server';

import { isMfaSatisfied, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import * as Sentry from '@sentry/nextjs';
import { logger } from '@/lib/logger';
import { createAuditService } from '@/services/audit.service';
import { getAuthenticatedUserForTenant, AuthError } from '@/lib/auth/get-session';
import { resolveAdminPermission } from '@/lib/auth/resolve-admin-permission';
import { orderRefusal } from '@/lib/orders/order-refusal';
import { createOrderService } from '@/services/order.service';
import { CANCEL_NEEDS_MONEY_AUTHORITY } from '@/services/order/order-lifecycle';
import { resolveKitchenTarget } from '@/services/order/kitchen-target';
import { dueFor } from '@/services/payment.calc';
import { createPaymentService, type PaymentSummary } from '@/services/payment.service';
import { createInventoryService } from '@/services/inventory.service';
import { createCouponService } from '@/services/coupon.service';
import { createOrderReadyService } from '@/services/order-ready.service';
import { createOrderAnnotationService, type OrderNote } from '@/services/order-annotation.service';
import type { PaymentStatus } from '@/types/admin.types';
import { ServiceError, type ServiceErrorCode } from '@/services/errors';
import { compOrderSchema, orderNoteSchema } from '@/lib/validations/house-account.schema';
import { ALL_PAYMENT_METHOD_IDS } from '@/lib/payments/methods';
import { MAX_TIP_AMOUNT } from '@/lib/validations/order.schema';
import { isFeatureEntitled } from '@/lib/plans/assert-feature';
import { scheduleLowStockCheck } from '@/lib/inventory/schedule-low-stock-check';
import {
  assertTenantServing,
  assertTenantServingForKitchen,
  TenantLockedError,
} from '@/lib/billing/assert-tenant-serving';
import {
  DISCOUNT_REQ,
  ORDERS_ADVANCE,
  ORDERS_VIEW,
  PAY_REQ,
  REFUND_REQ,
  orderStatusRequirement,
} from '@/lib/admin-roles';
import { overrideIdSchema } from '@/lib/validations/manager-code.schema';
import { isMerchantMethod, MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';
import {
  paymentReferenceField,
  paymentReferenceFor,
  paymentReferenceIssue,
} from '@/lib/validations/payment-reference.schema';
import { cashTenderedField, cashTenderedFor } from '@/lib/validations/cash-tendered.schema';

const deleteOrdersSchema = z.array(z.string().uuid()).min(1).max(200);

const updateOrderStatusSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  status: z.enum(['pending', 'preparing', 'ready', 'delivered', 'cancelled']),
  // Lot 3 : autorisation d'un responsable pour annuler avec un niveau borne.
  overrideId: overrideIdSchema.optional(),
});

/**
 * Lot 3 : message quand un geste borne arrive sans la validation d'un
 * responsable (l'interface ouvre le dialogue du code avant d'appeler).
 */
async function overrideRequiredError(): Promise<string> {
  const t = await getTranslations('orders');
  return t('overrideRequired');
}

const AMOUNT_CHANGED_MESSAGE =
  "Le montant de cette commande a changé depuis son ouverture. Rien n'est encaissé : fermez, puis rouvrez la commande pour voir le reste à payer.";

const markOrderPaidSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  // Same list as the database constraint (orders_payment_method_check).
  method: z.enum(ALL_PAYMENT_METHOD_IDS as [string, ...string[]]),
  // Ordre 2026-12-05 : numero de reference de la transaction (telephone ou
  // terminal). La regle "obligatoire hors especes" est appliquee APRES le
  // controle des droits (meme ordre que record_tender), voir l'action.
  // Montant que l'ecran a fait payer (pourboire ajoute compris), unites mineures.
  expectedMinor: z.number().int().nonnegative().optional(),
  reference: paymentReferenceField,
  // Integer MINOR units, ADDED to the tip already on the order. Coarse bound
  // here (the largest minor ceiling, 2-decimal currencies); markPaid applies
  // the exact per-currency ceiling on the resulting tip.
  tipAmount: z
    .number()
    .int()
    .min(0)
    .max(MAX_TIP_AMOUNT * 100)
    .optional(),
  // Cle d'idempotence du geste (la mutation hors ligne la porte) : un rejeu
  // retombe sur le versement d'origine (record_tender).
  clientRequestId: z.string().uuid().optional(),
  // Somme remise par le client (especes), unites mineures. Une valeur invalide
  // est abandonnee, jamais un refus (voir cash-tendered.schema.ts).
  cashTendered: cashTenderedField,
});

const paymentSummarySchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
});

// F5: `method` etait un texte libre de 50 caracteres. Le registre de caisse
// acceptait donc 'bitcoin' ou n'importe quelle chaine, ce qui casse tout
// rapprochement par moyen de paiement. Restreint au registre du produit.
const paymentMethodSchema = z.enum(ALL_PAYMENT_METHOD_IDS as [string, ...string[]]);

const recordTenderSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  amount: z.number().positive(),
  method: paymentMethodSchema,
  reference: paymentReferenceField,
  // F5: cle d'idempotence frappee par le client. Optionnelle pour ne pas casser
  // un appelant existant, mais la garantie n'existe que si elle est fournie.
  clientRequestId: z.string().uuid().optional(),
  cashTendered: cashTenderedField,
});

const refundOrderSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  amount: z.number().positive(),
  method: paymentMethodSchema,
  // F5: cle d'idempotence frappee par le client. Optionnelle pour ne pas casser
  // un appelant existant, mais la garantie n'existe que si elle est fournie.
  clientRequestId: z.string().uuid().optional(),
  overrideId: overrideIdSchema.optional(),
});

const updateItemStatusSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  itemIds: z.array(z.string().uuid()).min(1).max(200),
  status: z.enum(['pending', 'preparing', 'ready', 'served']),
});

const setCourseHeldSchema = z.object({
  tenantId: z.string().uuid(),
  orderId: z.string().uuid(),
  course: z.enum(['appetizer', 'main', 'dessert', 'drink']),
  held: z.boolean(),
});

type ActionResponse = {
  success?: boolean;
  error?: string;
  deletedCount?: number;
};

type OrderToDelete = {
  id: string;
  tenant_id: string;
  status: string | null;
  order_number: string | null;
  session_id: string | null;
  table_number: string | null;
};

/** Commandes traitees en meme temps avant une suppression groupee (200 au plus). */
const UNDO_BATCH_SIZE = 10;

/**
 * Supprimer une commande la defait d'abord comme une annulation : sinon les
 * ingredients restaient deduits pour un plat jamais prepare, sans aucune alerte
 * (le registre et le verificateur de nuit ne voient plus la commande).
 * L'annulation vient en premier : la base la refuse si un paiement est arrive
 * entre-temps, et une deduction en retard ne consomme plus rien. La remise en
 * stock est ATTENDUE, car `restock_order` ne rend rien une fois la commande
 * effacee. Elle passe aussi pour une commande deja annulee (sa remise part
 * apres la reponse et peut arriver trop tard) : elle ne rend jamais deux fois.
 * Renvoie le message d'erreur si une commande n'a pas pu etre defaite : rien
 * n'est alors supprime, et un second essai reprend ou le premier s'est arrete.
 */
async function undoOrdersBeforeDeletion(
  supabase: SupabaseClient,
  user: { id: string },
  orders: OrderToDelete[],
): Promise<string | null> {
  const admin = createAdminClient();
  const orderService = createOrderService(supabase);
  const inventoryService = createInventoryService(admin);
  const couponService = createCouponService(admin);

  const undo = async (order: OrderToDelete): Promise<void> => {
    if (order.status !== 'cancelled') await orderService.cancelOrder(order.id, order.tenant_id);
    await couponService.releaseForCancelledOrder(order.id, order.tenant_id);
    await inventoryService.restockOrder(order.id, order.tenant_id, user.id);
  };

  let errorMessage: string | null = null;
  for (let i = 0; i < orders.length && !errorMessage; i += UNDO_BATCH_SIZE) {
    const batch = orders.slice(i, i + UNDO_BATCH_SIZE);
    const results = await Promise.allSettled(batch.map(undo));
    for (const [k, result] of results.entries()) {
      if (result.status === 'fulfilled' || errorMessage) continue;
      const reason: unknown = result.reason;
      // Un collegue l'a effacee entre-temps : il n'y a plus rien a defaire.
      if (reason instanceof ServiceError && reason.code === 'NOT_FOUND') continue;
      logger.error('Order deletion: undoing an order failed, nothing deleted', reason);
      errorMessage =
        reason instanceof ServiceError && reason.code !== 'INTERNAL'
          ? `${batch[k].order_number ?? 'Commande'} : ${(await orderRefusal(reason.message)).replace(/\.$/, '')}.`
          : await orderRefusal(
              "Rien n'a été supprimé : le stock n'a pas pu être remis à jour. Réessayez.",
            );
      if (orders.length > 1) {
        errorMessage += ` ${await orderRefusal("Aucune commande n'a été supprimée, mais certaines ont pu être annulées.")}`;
      }
    }
  }
  // Le stock rendu referme les alertes des produits remontes.
  for (const tenantId of new Set(orders.map((o) => o.tenant_id))) scheduleLowStockCheck(tenantId);

  return errorMessage;
}

/** Une table dont la derniere commande vient d'etre supprimee est libre. */
function releaseTablesAfterDeletion(orders: OrderToDelete[]): void {
  const bySession = new Map<string, OrderToDelete>();
  for (const o of orders) if (o.session_id) bySession.set(o.session_id, o);
  if (bySession.size === 0) return;
  after(async () => {
    const service = createOrderService(createAdminClient());
    for (const [sessionId, o] of bySession) {
      await service
        .closeSessionIfFullySettled(sessionId, o.tenant_id, o.table_number)
        .catch((err: unknown) =>
          logger.error('Table release after order deletion failed', { err, sessionId }),
        );
    }
  });
}

/**
 * Deletes orders by their IDs.
 * Verifies the current user is an admin for the tenant owning the orders.
 * Deletes associated order_items first, then the orders themselves.
 */
export async function actionDeleteOrders(orderIds: string[]): Promise<ActionResponse> {
  const parsed = deleteOrdersSchema.safeParse(orderIds);
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  const supabase = await createClient();

  // Verify auth
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: await orderRefusal('Non authentifié') };
  }

  if (!(await isMfaSatisfied(supabase, user))) {
    return { error: await orderRefusal(MFA_REQUIRED_MESSAGE) };
  }

  // Verify the user is an admin for the tenant(s) of these orders.
  // Pull the payment status too: paid orders may not be hard-deleted (they are
  // the financial record).
  const { data: orders, error: fetchError } = await supabase
    .from('orders')
    .select('id, tenant_id, payment_status, status, order_number, session_id, table_number')
    .in('id', orderIds);

  if (fetchError) {
    logger.error('Failed to fetch orders for deletion', fetchError, { orderIds });
    return { error: await orderRefusal('La suppression a échoué. Réessayez.') };
  }

  if (!orders || orders.length === 0) {
    return { error: await orderRefusal('Commande introuvable') };
  }

  // Never destroy the financial record of a settled order (audit C7). Paid orders
  // must be voided/refunded (Phase 4), not deleted.
  const paidOrders = orders.filter((o) => o.payment_status === 'paid');
  if (paidOrders.length > 0) {
    return {
      error: await orderRefusal(
        "Impossible de supprimer une commande payée. Une commande réglée fait partie de l'historique financier.",
      ),
    };
  }

  // Get the tenant IDs involved
  const tenantIds = [...new Set(orders.map((o) => o.tenant_id))];

  // Detruire une note impayee efface sa trace: c'est "Annuler" EN ENTIER, jamais
  // par code (lot 3, decision F.5). La base exige la meme chose (politiques
  // DELETE de 20261204190000). La regle est appliquee ici, par restaurant: sans
  // elle, un membre refuse par la base recevait un succes (un DELETE refuse par
  // la RLS ne leve aucune erreur).
  // `resolveAdminPermission` ne retient que les membres VIVANTS (actifs, non
  // retires) du restaurant, ou un super-administrateur de la plateforme.
  for (const tid of tenantIds) {
    const { allowed } = await resolveAdminPermission(supabase, user.id, tid, 'orders.cancel');
    if (!allowed) {
      const t = await getTranslations('orders');
      return { error: t('deleteNeedsCancelFull') };
    }
  }

  // Coupure du restaurant: supprimer une commande est une ecriture. Place apres
  // la preuve d'appartenance et de droit, avant tout DELETE.
  for (const tid of tenantIds) {
    try {
      await assertTenantServing(tid);
    } catch (err) {
      if (err instanceof TenantLockedError) return { error: await orderRefusal(err.message) };
      throw err;
    }
  }

  const foundIds = orders.map((o) => o.id);

  // Une commande qui porte de l'argent au registre (acompte `partial`,
  // remboursement `refunded`, ou toute ligne `payments`) ne se supprime pas:
  // `payments.order_id` partait en cascade et l'encaissement disparaissait du
  // chiffre (revue L011). Le registre fait foi, pas seulement le statut. Lecture
  // en echec ferme: sans preuve qu'aucun argent n'est attache, on ne supprime rien.
  const { data: ledgerRows, error: ledgerError } = await supabase
    .from('payments')
    .select('order_id')
    .in('tenant_id', tenantIds)
    .in('order_id', foundIds)
    .limit(1);
  if (ledgerError) {
    logger.error('Failed to check payments before order deletion', ledgerError, {
      orderIds: foundIds,
    });
    return { error: await orderRefusal('La suppression a échoué. Réessayez.') };
  }
  if ((ledgerRows ?? []).length > 0) {
    return {
      error: await orderRefusal(
        'Cette commande a reçu des paiements, elle ne peut pas être supprimée.',
      ),
    };
  }

  const undoError = await undoOrdersBeforeDeletion(supabase, user, orders);
  if (undoError) return { error: undoError };

  // Les articles partent avec leur commande (`order_items.order_id` ON DELETE
  // CASCADE). On ne les supprime plus a part, AVANT la commande: si la base
  // refusait ensuite la commande (paiement arrive entre la verification et la
  // suppression, politique DELETE de 20261121200000), elle restait sans ses
  // articles alors que l'ecran annoncait "supprimee" (second contre-audit du
  // lot A). `count` dit combien de commandes la base a vraiment supprimees.
  const { error: deleteError, count: deletedCount } = await supabase
    .from('orders')
    .delete({ count: 'exact' })
    .in('id', foundIds);

  if (deleteError) {
    logger.error('Failed to delete orders', deleteError, { orderIds: foundIds });
    return { error: await orderRefusal('La suppression a échoué. Réessayez.') };
  }

  // Un DELETE refuse par la RLS ne leve aucune erreur: on relit ce qui reste
  // pour annoncer le nombre de commandes vraiment supprimees.
  let deletedOrders = orders;
  if (deletedCount !== foundIds.length) {
    const { data: remaining, error: remainingError } = await supabase
      .from('orders')
      .select('id')
      .in('id', foundIds);
    // Sans relecture fiable, on ne sait pas lesquelles sont parties: la reponse
    // le dit (troisieme contre-audit).
    if (remainingError) {
      logger.error('Orders deletion incomplete and re-read failed', remainingError, {
        requested: foundIds.length,
        deletedCount,
      });
      return {
        error: await orderRefusal(
          "Une partie des commandes n'a peut-être pas été supprimée. Rechargez la page pour voir la liste à jour.",
        ),
      };
    }
    const remainingIds = new Set((remaining ?? []).map((o) => o.id as string));
    deletedOrders = orders.filter((o) => !remainingIds.has(o.id));
  }

  releaseTablesAfterDeletion(deletedOrders);

  logger.info('Orders deleted', {
    requested: foundIds.length,
    deleted: deletedOrders.length,
    orderIds: deletedOrders.map((o) => o.id),
  });

  // Le journal d'audit est ecrit par la base, dans la meme transaction que la
  // suppression (declencheur trg_journal_commandes_supprimees). Ne pas l'ecrire
  // aussi ici : la ligne serait en double.

  if (deletedOrders.length !== foundIds.length) {
    const t = await getTranslations('orderRefusals');
    return {
      error: t('partialDelete', {
        missing: foundIds.length - deletedOrders.length,
        total: foundIds.length,
      }),
      deletedCount: deletedOrders.length,
    };
  }
  return { success: true, deletedCount: deletedOrders.length };
}

/**
 * Updates the status of an order.
 * Verifies the current user is a staff member (server or above) for the tenant.
 */
/**
 * Frees the table once all its orders are paid AND served (or cancelled), as a
 * system consequence of the kitchen/floor gesture. Runs with the service role:
 * closing a session is gated by `orders.pay` under RLS, which the chef and the
 * waiter do not have - with their client the close matched 0 rows in silence
 * and a table paid up front stayed "occupied" for good (audit caisse
 * 2026-11-15). Tenant-scoped explicitly. Never fails the gesture itself.
 */
function releaseTableWhenDone(tenantId: string, orderId: string): void {
  after(async () => {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from('orders')
        .select('session_id, table_number')
        .eq('id', orderId)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      const row = data as { session_id?: string | null; table_number?: string | null } | null;
      if (row?.session_id) {
        await createOrderService(admin).closeSessionIfFullySettled(
          row.session_id,
          tenantId,
          row.table_number,
        );
      }
    } catch (err) {
      logger.error('Table release after order status failed', { err, orderId });
    }
  });
}

export async function actionUpdateOrderStatus(
  tenantId: string,
  orderId: string,
  status: string,
  overrideId?: string,
): Promise<{
  success?: boolean;
  error?: string;
  code?: ServiceErrorCode;
}> {
  const parsed = updateOrderStatusSchema.safeParse({ tenantId, orderId, status, overrideId });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    // Le droit depend du statut pose (`orderStatusRequirement`): "en
    // preparation" et "pret" sont des gestes de cuisine (`kitchen.track`),
    // servir reste ouvert a la salle. ANNULER est "Annuler" (lot 3) : en entier
    // sans code, borne avec le code d'un responsable (juge par la base).
    const { supabase, user, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      orderStatusRequirement(parsed.data.status),
    );

    // Lot 2 : l'ecran cuisine envoie l'identifiant de cuisine, les autres ecrans
    // `orders.id`. Resolu APRES le controle du droit (voir kitchen-target.ts).
    const target = await resolveKitchenTarget(
      createAdminClient(),
      parsed.data.tenantId,
      parsed.data.orderId,
      levels['orders.take'] === 'full',
    );
    if (!target) {
      return { error: await orderRefusal('Commande introuvable'), code: 'NOT_FOUND' };
    }
    const realOrderId = target.orderId;

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    // Geste de cuisine: a la fin d'un essai, la cuisine finit les commandes
    // passees avant `trial_ends_at` (decision produit du 2026-11-09).
    const finishingAfterTrial = await assertTenantServingForKitchen(
      parsed.data.tenantId,
      realOrderId,
    );
    const service = createOrderService(supabase);
    if (
      parsed.data.status === 'cancelled' &&
      levels['orders.cancel'] !== 'full' &&
      !parsed.data.overrideId
    ) {
      return { error: await overrideRequiredError() };
    }
    if (parsed.data.status === 'cancelled') {
      // Cancellation reverses side-effects (audit C7), in two halves by design:
      //  - cancelOrder (authenticated): refuse a paid order, set
      //    status='cancelled' by a guarded update.
      //  - coupon given back with the service role by a database function
      //    that starts from the ORDER (cancelled, same restaurant, not given
      //    back yet): idempotent, so it also runs when the order was already
      //    cancelled, which retries a release that failed (audit B67).
      //  - stock given back only by the call that really cancelled (audit
      //    B123). Neither `unclaim_coupon_usage` nor `restock_order` is
      //    callable by a staff session.
      const cancelledNow = await service.cancelOrder(
        realOrderId,
        parsed.data.tenantId,
        parsed.data.overrideId,
      );
      // Never throws: a failure is logged, the cancellation itself stands.
      await createCouponService(createAdminClient()).releaseForCancelledOrder(
        realOrderId,
        parsed.data.tenantId,
      );
      // A cancelled order no longer holds its table.
      releaseTableWhenDone(parsed.data.tenantId, realOrderId);

      // Fin d'essai: le plan effectif retombe sur le plan stocke (souvent sans
      // stock), mais la commande a ete destockee pendant l'essai. Sans ce cas,
      // l'annuler laisserait le stock faux a vie. `restock_order` ne rend que
      // ce qui a ete deduit pour cette commande: sans destockage, rien ne bouge.
      // Only the call that really cancelled restocks (audit B123): a second tap
      // on an order already cancelled used to schedule a second restock.
      const hasInventory =
        cancelledNow &&
        (finishingAfterTrial ||
          (await isFeatureEntitled(supabase, parsed.data.tenantId, 'canAccessInventory')));

      if (hasInventory) {
        const cancelledOrderId = realOrderId;
        const cancelledTenantId = parsed.data.tenantId;
        // Scheduled via after(), like the destock on order creation: a bare
        // fire-and-forget promise is raced by the serverless freeze that follows
        // the response, so the stock could silently never come back.
        after(async () => {
          try {
            const adminSupabase = createAdminClient();
            await createInventoryService(adminSupabase).restockOrder(
              cancelledOrderId,
              cancelledTenantId,
              user.id,
            );
            // Le stock rendu referme les alertes des produits remontes.
            scheduleLowStockCheck(cancelledTenantId);
          } catch (err) {
            logger.error('Order cancel: auto-restock failed (non-blocking)', {
              err,
              orderId: cancelledOrderId,
            });
            Sentry.captureException(err, {
              tags: { area: 'inventory-restock' },
              extra: { orderId: cancelledOrderId, tenantId: cancelledTenantId },
            });
            // Case 26 (D4): the restaurant is told, like a failed deduction.
            // notifyDestockFailed never throws (it is itself the error path).
            const { notifyDestockFailed } = await import('@/services/notification.service');
            await notifyDestockFailed({
              tenantId: cancelledTenantId,
              orderId: cancelledOrderId,
              kind: 'restock',
            });
          }
        });
      }
    } else {
      const changed = await service.updateStatus(
        target.viaViews ? target.kitchenId : realOrderId,
        parsed.data.tenantId,
        parsed.data.status,
        target.viaViews ? 'kitchen_orders' : 'orders',
      );
      // Served: the table may now be free (paid AND served).
      if (changed && parsed.data.status === 'delivered') {
        releaseTableWhenDone(parsed.data.tenantId, realOrderId);
      }
      // A second tap or an outbox replay is a no-op: no second push.
      if (changed && parsed.data.status === 'ready') {
        // Owner decision 2026-11-14: the waiter's phone rings and vibrates when
        // the kitchen marks the order ready, even screen off (push). after():
        // the kitchen tap answers first, the push never delays it.
        const readyOrderId = realOrderId;
        const readyTenantId = parsed.data.tenantId;
        after(async () => {
          try {
            await createOrderReadyService(createAdminClient()).notifyReady(
              readyTenantId,
              readyOrderId,
            );
          } catch (err) {
            logger.error('Order ready push could not start', err, { orderId: readyOrderId });
          }
        });
      }
    }
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      if (
        (err.details as { reason?: string } | undefined)?.reason === CANCEL_NEEDS_MONEY_AUTHORITY
      ) {
        const t = await getTranslations('orders');
        return { error: t('cancelNeedsMoneyAuthority'), code: err.code };
      }
      return { error: await orderRefusal(err.message), code: err.code };
    }
    logger.error('actionUpdateOrderStatus: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Updates the kitchen item_status of one or more order_items belonging to an order.
 * Isolation: the order is first verified to belong to the tenant (session-bound),
 * then the write is scoped by tenant_id AND order_id: a foreign itemId cannot be
 * written because it would not match order_id of a tenant-owned order.
 */
export async function actionUpdateItemStatus(
  tenantId: string,
  orderId: string,
  itemIds: string[],
  status: string,
): Promise<{ success?: boolean; error?: string; code?: ServiceErrorCode }> {
  const parsed = updateItemStatusSchema.safeParse({ tenantId, orderId, itemIds, status });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    // Meme regle que le statut d'une commande: "en preparation" et "pret"
    // exigent `kitchen.track`.
    const { supabase, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      orderStatusRequirement(parsed.data.status),
    );

    // Lot 2 : identifiant de cuisine ou `orders.id` (voir kitchen-target.ts).
    const target = await resolveKitchenTarget(
      createAdminClient(),
      parsed.data.tenantId,
      parsed.data.orderId,
      levels['orders.take'] === 'full',
    );
    if (!target) {
      return { error: await orderRefusal('Commande introuvable') };
    }
    const scopedOrderId = target.viaViews ? target.kitchenId : target.orderId;

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    // Geste de cuisine: a la fin d'un essai, la cuisine finit les commandes
    // passees avant `trial_ends_at` (decision produit du 2026-11-09).
    await assertTenantServingForKitchen(parsed.data.tenantId, target.orderId);

    // Verify the order belongs to the verified tenant before touching its items.
    const { data: order, error: orderError } = await supabase
      .from(target.viaViews ? 'kitchen_orders' : 'orders')
      .select('id')
      .eq('id', scopedOrderId)
      .eq('tenant_id', parsed.data.tenantId)
      .maybeSingle();

    if (orderError) {
      logger.error('actionUpdateItemStatus: order lookup failed', orderError, {
        tenantId,
        orderId,
      });
      return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
    }
    if (!order) {
      return { error: await orderRefusal('Commande introuvable') };
    }

    // Scope the write by order_id (tenant-owned) AND the targeted item ids.
    const { error: updateError } = await supabase
      .from(target.viaViews ? 'kitchen_order_items' : 'order_items')
      .update({ item_status: parsed.data.status })
      .eq('order_id', scopedOrderId)
      .eq('tenant_id', parsed.data.tenantId)
      .in('id', parsed.data.itemIds);

    if (updateError) {
      logger.error('actionUpdateItemStatus: update failed', updateError, { tenantId, orderId });
      return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
    }
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionUpdateItemStatus: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Hold or fire a whole course of an order (KDS coursing).
 */
export async function actionSetCourseHeld(
  tenantId: string,
  orderId: string,
  course: string,
  held: boolean,
): Promise<{ success?: boolean; error?: string; code?: ServiceErrorCode }> {
  const parsed = setCourseHeldSchema.safeParse({ tenantId, orderId, course, held });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      ORDERS_ADVANCE,
    );

    // Lot 2 : identifiant de cuisine ou `orders.id` (voir kitchen-target.ts).
    const target = await resolveKitchenTarget(
      createAdminClient(),
      parsed.data.tenantId,
      parsed.data.orderId,
      levels['orders.take'] === 'full',
    );
    if (!target) {
      return { error: await orderRefusal('Commande introuvable'), code: 'NOT_FOUND' };
    }

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    // Geste de cuisine: a la fin d'un essai, la cuisine finit les commandes
    // passees avant `trial_ends_at` (decision produit du 2026-11-09).
    await assertTenantServingForKitchen(parsed.data.tenantId, target.orderId);
    await createOrderService(supabase).setCourseHeld(
      target.viaViews ? target.kitchenId : target.orderId,
      parsed.data.tenantId,
      parsed.data.course,
      parsed.data.held,
      target.viaViews ? 'kitchen_order_items' : 'order_items',
    );
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message), code: err.code };
    }
    logger.error('actionSetCourseHeld: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Refait le statut d'une commande au registre solde, SANS jamais encaisser :
 * `recalculer_reglement_commande` (role service seulement) verrouille la
 * commande et recalcule depuis le registre. Le solde lu plus haut l'a ete hors
 * verrou par le client du membre : s'en servir pour "encaisser le solde"
 * pourrait creer un versement fantome (remboursement concurrent, ligne
 * invisible pour la caisse).
 */
async function repairSettledStatus(orderId: string, tenantId: string): Promise<void> {
  const { error } = await createAdminClient().rpc('recalculer_reglement_commande', {
    p_order_id: orderId,
    p_tenant_id: tenantId,
  });
  if (error) {
    logger.error('repairSettledStatus: recalcul impossible', error, { orderId, tenantId });
  }
}

/**
 * Encaisse le solde d'une commande `partial` (A2), au registre. Plafonne par
 * record_tender: un rejeu trouve un solde nul et n'encaisse rien (il repond
 * alors `paid: false`, "deja reglee"). Le solde est lu cote serveur, jamais
 * recu du client.
 */
async function settlePartialBalance(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orderId: string,
  tenantId: string,
  method: string,
  reference: string | null,
  tipAmount: number | undefined,
  adminUserId: string,
  cashTendered: number | null,
): Promise<{ success?: boolean; paid?: boolean; error?: string; code?: ServiceErrorCode }> {
  const paymentService = createPaymentService(supabase);
  const summary = await paymentService.getSummary(orderId, tenantId);
  const balance = summary.due - summary.net;
  if (balance <= 0) {
    // Registre solde mais commande restee `partial` : cas HISTORIQUE (avant
    // record_tender, la mise a jour du statut pouvait echouer apres le
    // versement). Recalcul seul en base, qui n'insere jamais rien (et libere la
    // table). Le droit `orders.pay` et le restaurant ont ete verifies par
    // l'appelant.
    await repairSettledStatus(orderId, tenantId);
    return { success: true, paid: false };
  }
  // Aucun chemin n'ajoute un pourboire a une commande deja payee en partie: la
  // fiche (OrderPaymentPanel) n'a pas de champ de pourboire, recordTender
  // plafonne au du, et encaisser_commande (PR #446) ne l'ajoute qu'a une
  // commande encore `pending`. Le message ne promet donc aucun autre chemin.
  if ((tipAmount ?? 0) > 0) {
    return {
      error: await orderRefusal(
        'Un pourboire ne peut pas être ajouté à une commande déjà payée en partie. Encaissez le solde sans pourboire.',
      ),
    };
  }
  const parsedMethod = paymentMethodSchema.safeParse(method);
  if (!parsedMethod.success) return { error: await orderRefusal('Moyen de paiement invalide') };
  try {
    const after = await paymentService.recordTender(orderId, tenantId, {
      amount: balance,
      method: parsedMethod.data,
      reference,
      cashTendered,
      createdBy: adminUserId,
    });
    // `paid` seulement si CET appel a fait entrer de l'argent.
    return { success: true, paid: after.paymentStatus === 'paid' && after.net > summary.net };
  } catch (err) {
    // Course entre deux caisses: l'autre a encaisse le solde entre notre
    // lecture et notre ecriture, et la garde du registre refuse "Montant
    // superieur au solde du". Si le solde relu est nul, la commande est
    // reglee: on repond "deja reglee" au lieu d'une erreur (second
    // contre-audit du lot A). Sinon l'erreur reste vraie.
    if (err instanceof ServiceError && err.code === 'VALIDATION') {
      const reread = await paymentService.getSummary(orderId, tenantId);
      if (reread.due - reread.net <= 0) {
        await repairSettledStatus(orderId, tenantId);
        return { success: true, paid: false };
      }
    }
    throw err;
  }
}

/**
 * Marks an order as paid. Money: needs `orders.pay`, which the waiter and the
 * chef do not hold by default.
 */
export async function actionMarkOrderPaid(
  tenantId: string,
  orderId: string,
  method: string,
  tipAmount?: number,
  clientRequestId?: string,
  reference?: string,
  cashTendered?: number,
  expectedMinor?: number,
): Promise<{ success?: boolean; paid?: boolean; error?: string; code?: ServiceErrorCode }> {
  const parsed = markOrderPaidSchema.safeParse({
    tenantId,
    orderId,
    method,
    reference,
    tipAmount,
    clientRequestId,
    cashTendered,
    expectedMinor,
  });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }
  const tenderReference = paymentReferenceFor(parsed.data.method, parsed.data.reference);
  const tenderCash = cashTenderedFor(parsed.data.method, parsed.data.cashTendered);

  try {
    const { supabase, adminUserId, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      PAY_REQ,
    );
    // Lot 3 (F.4) : le niveau borne (serveur) encaisse le mobile money seulement.
    if (levels['orders.pay'] !== 'full' && !isMerchantMethod(parsed.data.method)) {
      return { error: await orderRefusal(MERCHANT_ONLY_MESSAGE), code: 'UNAUTHORIZED' };
    }
    // Ordre 2026-12-05 : reference de la transaction obligatoire hors especes,
    // verifiee apres les droits (meme ordre que record_tender).
    const referenceIssue = paymentReferenceIssue(parsed.data.method, parsed.data.reference);
    if (referenceIssue) return { error: await orderRefusal(referenceIssue), code: 'VALIDATION' };

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    await assertTenantServing(parsed.data.tenantId);

    // Plan gate: tips are Pro+ (canAccessTips, see pricing-data.ts). Enforce here
    // because payment-time tips reach the DB via markPaid, not the order route.
    if ((parsed.data.tipAmount ?? 0) > 0) {
      if (!(await isFeatureEntitled(supabase, parsed.data.tenantId, 'canAccessTips'))) {
        return { error: await orderRefusal('Les pourboires ne sont pas inclus dans votre offre.') };
      }
    }
    // Une commande `partial` (acompte deja pris) ne passe PAS par markPaid, qui
    // ne bascule qu'une commande `pending` (et selon sa version repond
    // "deja reglee" ou leve une erreur): la caisse encaissait le solde sans
    // qu'il entre au registre (revue L011, A2). Le statut est lu ici, borne au
    // restaurant, AVANT tout appel a markPaid.
    const { data: current, error: currentError } = await supabase
      .from('orders')
      .select('payment_status, total, tip_amount')
      .eq('id', parsed.data.orderId)
      .eq('tenant_id', parsed.data.tenantId)
      .maybeSingle();
    if (currentError) {
      logger.error('actionMarkOrderPaid: order lookup failed', currentError, { tenantId, orderId });
      return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
    }
    // L'ecran a pu rester ouvert pendant qu'un autre poste prenait un acompte ou
    // ajoutait un article : ne pas inscrire une autre somme que celle recue.
    // Une commande deja reglee (rejeu du meme geste) n'est pas concernee.
    if (
      parsed.data.expectedMinor !== undefined &&
      (current?.payment_status === 'pending' || current?.payment_status === 'partial')
    ) {
      let owed = dueFor({
        total: Number(current.total ?? 0),
        tip_amount: Number(current.tip_amount ?? 0),
        display_currency: null,
      });
      if (current.payment_status === 'partial') {
        const summary = await createPaymentService(supabase).getSummary(
          parsed.data.orderId,
          parsed.data.tenantId,
        );
        owed = summary.due - summary.net;
      }
      if (owed > 0 && owed + (parsed.data.tipAmount ?? 0) !== parsed.data.expectedMinor) {
        return { error: await orderRefusal(AMOUNT_CHANGED_MESSAGE), code: 'VALIDATION' };
      }
    }
    if (current?.payment_status === 'partial') {
      return await settlePartialBalance(
        supabase,
        parsed.data.orderId,
        parsed.data.tenantId,
        parsed.data.method,
        tenderReference,
        parsed.data.tipAmount,
        adminUserId,
        tenderCash,
      );
    }

    // paid=false means the order was already settled (idempotent no-op). The call
    // still succeeds; callers can use `paid` to skip duplicate side-effects.
    const { paid } = await createOrderService(supabase).markPaid(
      parsed.data.orderId,
      parsed.data.tenantId,
      {
        method: parsed.data.method,
        reference: tenderReference,
        cashTendered: tenderCash,
        tipAmount: parsed.data.tipAmount,
        clientRequestId: parsed.data.clientRequestId,
        createdBy: adminUserId,
      },
    );
    return { success: true, paid };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message), code: err.code };
    }
    logger.error('actionMarkOrderPaid: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Record one split / partial tender against an order. Multiple calls accumulate
 * in the append-only payments ledger; the order's payment_status is recomputed
 * (pending -> partial -> paid) after each tender. Money: `orders.pay`.
 */
export async function actionRecordTender(
  tenantId: string,
  orderId: string,
  amount: number,
  method: string,
  clientRequestId?: string,
  reference?: string,
  cashTendered?: number,
): Promise<{
  success?: boolean;
  paymentStatus?: PaymentStatus;
  net?: number;
  due?: number;
  error?: string;
  code?: ServiceErrorCode;
}> {
  const parsed = recordTenderSchema.safeParse({
    tenantId,
    orderId,
    amount,
    method,
    reference,
    clientRequestId,
    cashTendered,
  });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase, adminUserId, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      PAY_REQ,
    );
    if (levels['orders.pay'] !== 'full' && !isMerchantMethod(parsed.data.method)) {
      return { error: await orderRefusal(MERCHANT_ONLY_MESSAGE) };
    }
    const referenceIssue = paymentReferenceIssue(parsed.data.method, parsed.data.reference);
    if (referenceIssue) return { error: await orderRefusal(referenceIssue) };

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    await assertTenantServing(parsed.data.tenantId);
    const summary = await createPaymentService(supabase).recordTender(
      parsed.data.orderId,
      parsed.data.tenantId,
      {
        amount: parsed.data.amount,
        method: parsed.data.method,
        reference: paymentReferenceFor(parsed.data.method, parsed.data.reference),
        cashTendered: cashTenderedFor(parsed.data.method, parsed.data.cashTendered),
        createdBy: adminUserId,
        clientRequestId: parsed.data.clientRequestId,
      },
    );
    return {
      success: true,
      paymentStatus: summary.paymentStatus,
      net: summary.net,
      due: summary.due,
    };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionRecordTender: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Refund part or all of an order's net settled amount. Inserts an offsetting
 * ledger row and recomputes payment_status (-> partial or refunded). Lot 3:
 * "Rembourser" in full refunds directly; the bounded level (cashier) needs a
 * manager's validation (`overrideId`), consumed by `record_refund` in the same
 * transaction. The waiter has no refund at all, even with a code.
 */
export async function actionRefundOrder(
  tenantId: string,
  orderId: string,
  amount: number,
  method: string,
  clientRequestId?: string,
  overrideId?: string,
): Promise<{
  success?: boolean;
  paymentStatus?: PaymentStatus;
  error?: string;
  code?: ServiceErrorCode;
}> {
  const parsed = refundOrderSchema.safeParse({
    tenantId,
    orderId,
    amount,
    method,
    clientRequestId,
    overrideId,
  });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase, adminUserId, levels } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      REFUND_REQ,
    );
    if (levels['orders.refund'] !== 'full' && !parsed.data.overrideId) {
      return { error: await overrideRequiredError() };
    }

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    await assertTenantServing(parsed.data.tenantId);
    const summary = await createPaymentService(supabase).refund(
      parsed.data.orderId,
      parsed.data.tenantId,
      {
        amount: parsed.data.amount,
        method: parsed.data.method,
        createdBy: adminUserId,
        clientRequestId: parsed.data.clientRequestId,
        overrideId: parsed.data.overrideId,
      },
    );
    return { success: true, paymentStatus: summary.paymentStatus };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionRefundOrder: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Read the payment ledger summary for an order (amount due, net settled, status,
 * the list of tenders). Used by the order detail payment panel. Read-only, so
 * `ORDERS_VIEW` is enough: whoever can open the order sees what is paid, and
 * only the money actions themselves need `orders.pay`.
 */
export async function actionGetPaymentSummary(
  tenantId: string,
  orderId: string,
): Promise<{ summary?: PaymentSummary; error?: string; code?: ServiceErrorCode }> {
  const parsed = paymentSummarySchema.safeParse({ tenantId, orderId });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, ORDERS_VIEW);
    const summary = await createPaymentService(supabase).getSummary(
      parsed.data.orderId,
      parsed.data.tenantId,
    );
    return { summary };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionGetPaymentSummary: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Comp / offer an order (close it for FREE). Lot 3 (F.5): offering is a 100 %
 * discount, so it follows "Remise": in full without a code, bounded (cashier,
 * waiter) with a manager's validation (`overrideId`) consumed by
 * `offrir_commande` in the same transaction. Comp is columns-only
 * on the order (never a payments row) and
 * is auto-excluded from revenue (payment_status='comp' is not 'paid'). A comped
 * transition is snapshotted into the audit log; an idempotent replay is not.
 */
export async function actionCompOrder(
  tenantId: string,
  orderId: string,
  reason: string,
  overrideId?: string,
): Promise<{
  success?: boolean;
  paymentStatus?: PaymentStatus;
  error?: string;
  code?: ServiceErrorCode;
}> {
  const parsed = compOrderSchema.safeParse({ tenantId, orderId, reason });
  const parsedOverride = overrideIdSchema.optional().safeParse(overrideId);
  if (!parsed.success || !parsedOverride.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase, user, levels, postes } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      DISCOUNT_REQ,
    );
    if (levels['orders.discount'] !== 'full' && !parsedOverride.data) {
      return { error: await overrideRequiredError() };
    }

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    await assertTenantServing(parsed.data.tenantId);
    const result = await createPaymentService(supabase).compOrder(
      parsed.data.orderId,
      parsed.data.tenantId,
      { reason: parsed.data.reason, overrideId: parsedOverride.data },
    );

    // Audit only a real comp transition (skip idempotent replays).
    if (result.comped) {
      createAuditService(createAdminClient(), {
        tenantId: parsed.data.tenantId,
        userId: user.id,
        userEmail: user.email ?? undefined,
        userRole: postes.join('+'),
      }).log({
        action: 'update',
        entityType: 'order',
        entityId: parsed.data.orderId,
        metadata: { comp: true, reason: parsed.data.reason },
      });
    }

    return { success: true, paymentStatus: result.summary.paymentStatus };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionCompOrder: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * Append a manager note to an order (immutable audit trail). Staff (server or
 * above) may leave a note. The note is stamped with the actor's admin_users.id.
 */
export async function actionAddOrderNote(
  tenantId: string,
  orderId: string,
  note: string,
): Promise<{ success?: boolean; note?: OrderNote; error?: string; code?: ServiceErrorCode }> {
  const parsed = orderNoteSchema.safeParse({ tenantId, orderId, note });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase, adminUserId } = await getAuthenticatedUserForTenant(
      parsed.data.tenantId,
      ORDERS_ADVANCE,
    );

    // Coupure du restaurant: ces actions sont appelees EN DIRECT par
    // l'interface (OrderPaymentPanel, CompOrderDialog), donc la garde de
    // `/api/orders/mutations` ne les couvre pas. Voir assert-tenant-serving.ts.
    await assertTenantServing(parsed.data.tenantId);
    const created = await createOrderAnnotationService(supabase).addOrderNote(
      parsed.data.orderId,
      parsed.data.tenantId,
      { note: parsed.data.note, createdBy: adminUserId },
    );
    return { success: true, note: created };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionAddOrderNote: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}

/**
 * List the manager notes of an order (oldest first). Read-only: `ORDERS_VIEW`.
 */
export async function actionListOrderNotes(
  tenantId: string,
  orderId: string,
): Promise<{ notes?: OrderNote[]; error?: string; code?: ServiceErrorCode }> {
  const parsed = paymentSummarySchema.safeParse({ tenantId, orderId });
  if (!parsed.success) {
    return { error: await orderRefusal('Donnees invalides') };
  }

  try {
    const { supabase } = await getAuthenticatedUserForTenant(parsed.data.tenantId, ORDERS_VIEW);
    const notes = await createOrderAnnotationService(supabase).listOrderNotes(
      parsed.data.orderId,
      parsed.data.tenantId,
    );
    return { notes };
  } catch (err) {
    if (err instanceof AuthError) {
      return { error: await orderRefusal(err.message) };
    }
    if (err instanceof ServiceError) {
      return { error: await orderRefusal(err.message) };
    }
    logger.error('actionListOrderNotes: unexpected error', { err, tenantId, orderId });
    return { error: await orderRefusal('Erreur interne'), code: 'INTERNAL' };
  }
}
