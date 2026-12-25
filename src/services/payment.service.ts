import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import { createOrderService } from './order.service';
import type { CompInput, CompResult, PaymentSummary, TenderInput } from './payment.types';
import { summarize } from './payment.calc';
import { fetchOrder, fetchTenders } from './payment.queries';
import { callRecordTender, OTHER_GESTURE_MESSAGE } from './payment.record-tender';

/**
 * Payment service - split / partial / refund tenders (audit findings H2 + H8,
 * Phase 3 of the order->payment refonte).
 *
 * The simple full-payment fast path stays in order.service markPaid. This service
 * handles the multi-tender cases: a check settled across several payments, an
 * under-payment that leaves an order 'partial', and refunds (offsetting rows).
 *
 * Every tender is one append-only row in the payments ledger. payment_status on
 * orders is recomputed from the ledger after each write - never the other way
 * round. All queries are tenant-scoped.
 *
 * MONEY UNITS: every amount here (orders.total, orders.tip_amount,
 * payments.amount, and the derived due/net/completed/refunded) is an integer in
 * the currency's MINOR units. Comparisons and sums are plain integer arithmetic -
 * no per-currency rounding is needed (an integer minor amount is already exact).
 */

// Re-export the public types so callers keep importing them from this module.
export type { PaymentSummary, CompResult } from './payment.types';

export function createPaymentService(supabase: SupabaseClient) {
  return {
    /**
     * Aggregated payment state for an order, derived from the ledger.
     * Tenant-scoped. Throws NOT_FOUND if the order does not exist.
     */
    async getSummary(orderId: string, tenantId: string): Promise<PaymentSummary> {
      const order = await fetchOrder(supabase, orderId, tenantId);
      const tenders = await fetchTenders(supabase, orderId, tenantId);
      return summarize(order, tenders);
    },

    /**
     * Record one tender against an order. Multiple calls accumulate, so this is
     * the split / partial entry point: call it once per tender.
     *
     * Everything happens in ONE database transaction (`record_tender`, audit
     * 2026-12-03 constat 3.2): under the order lock it checks the rights, the
     * replay key, a cancelled or offered order and the balance ceiling, writes
     * the ledger row (with the transaction reference, required for every method
     * but cash), recomputes payment_status / paid_at / payment_method and
     * frees the table once settled. There is no intermediate state left to
     * repair, hence no "stuck partial" case any more. Tenant-scoped.
     */
    async recordTender(
      orderId: string,
      tenantId: string,
      { amount, method, reference, cashTendered, createdBy, clientRequestId }: TenderInput,
    ): Promise<PaymentSummary> {
      if (amount <= 0) {
        throw new ServiceError('Le montant doit être supérieur à zéro', 'VALIDATION');
      }
      await callRecordTender(supabase, {
        orderId,
        tenantId,
        amount,
        method,
        reference: reference ?? null,
        cashTendered: cashTendered ?? null,
        createdBy: createdBy ?? null,
        clientRequestId: clientRequestId ?? null,
      });
      return this.getSummary(orderId, tenantId);
    },

    /**
     * Refund part or all of the net settled amount. Inserts an offsetting
     * 'refunded' row (positive amount) - the ledger is append-only, settled rows
     * are never mutated. Cannot refund more than the current net. Tenant-scoped.
     */
    async refund(
      orderId: string,
      tenantId: string,
      { amount, method, createdBy, clientRequestId, overrideId }: TenderInput,
    ): Promise<PaymentSummary> {
      if (amount <= 0) {
        throw new ServiceError('Le montant doit être supérieur à zéro', 'VALIDATION');
      }

      // Commande introuvable -> NOT_FOUND avant tout mouvement de caisse.
      await fetchOrder(supabase, orderId, tenantId);

      // F5: le controle "montant <= net" vit dans la RPC, PAS ici. Lu cote
      // application, il etait un TOCTOU: `summarize` etait evalue AVANT
      // l'insertion, donc deux remboursements concurrents du net total passaient
      // tous les deux le test et sortaient DEUX FOIS l'argent de la caisse. La
      // RPC verrouille la commande (SELECT ... FOR UPDATE) et recalcule le net
      // dans la meme transaction que l'INSERT: le second attend, puis echoue.
      const { error } = await supabase.rpc('record_refund', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
        p_amount: amount,
        p_method: method,
        p_created_by: createdBy ?? null,
        p_client_request_id: clientRequestId ?? null,
        p_autorisation: overrideId ?? null,
      });

      if (error) {
        if ((error as { hint?: string }).hint === 'remboursement_exige_validation') {
          throw new ServiceError(
            "Rembourser demande la validation d'un responsable (code expire ou déjà utilise : redemandez-le).",
            'UNAUTHORIZED',
            error,
          );
        }
        if ((error as { hint?: string }).hint === 'cle_autre_geste') {
          throw new ServiceError(OTHER_GESTURE_MESSAGE, 'VALIDATION', error);
        }
        // La RPC leve check_violation quand le montant depasse le net encaisse:
        // (la garde du registre, pour l'insertion directe, leve 22023 avec un
        // autre message: ce chemin-ci passe toujours par la RPC)
        // c'est une erreur d'entree, pas une panne.
        if (error.code === '23514' || /depasse le montant encaisse/.test(error.message ?? '')) {
          throw new ServiceError(
            'Le montant du remboursement dépasse le montant encaissé',
            'VALIDATION',
          );
        }
        throw new ServiceError('Erreur lors du remboursement', 'INTERNAL', error);
      }

      // record_refund recomputes the status in the same transaction.
      return this.getSummary(orderId, tenantId);
    },

    /**
     * Comp / offer an order: close it for FREE (no tender). Lot 3 (F.5): a
     * 100 % discount, gated by "Remise" (in full, or bounded with a manager's
     * validation consumed by the database).
     *
     * Comp is COLUMNS-ONLY on orders (payment_status='comp', is_comp, comp_reason,
     * comped_by, comped_at, comp_amount). It is NEVER written to the payments
     * ledger: summarize() maps any non-'refunded' tender row to 'completed', so a
     * comp ledger row would inflate net revenue. Because payment_status becomes
     * 'comp' (not 'paid'), the order is auto-excluded from get_daily_revenue /
     * get_order_summary / get_top_items (all filter payment_status='paid') and
     * is traced only by the comp columns above.
     *
     * Destock already ran at order creation - a comped order still consumed its
     * ingredients, so this does NOT touch stock (order.service is never called for
     * comp). Tenant-scoped, optimistic (only a 'pending' order can be comped).
     */
    async compOrder(
      orderId: string,
      tenantId: string,
      { reason, overrideId }: CompInput,
    ): Promise<CompResult> {
      const order = await fetchOrder(supabase, orderId, tenantId);

      if (order.status === 'cancelled') {
        throw new ServiceError("Impossible d'offrir une commande annulée", 'CONFLICT');
      }
      if (order.payment_status === 'paid') {
        throw new ServiceError(
          'Cette commande est déjà payée. Utilisez un remboursement.',
          'CONFLICT',
        );
      }
      if (order.payment_status === 'comp') {
        // Idempotent replay: already offered. No second write, no second audit
        // side-effect (the action reads `comped` to decide whether to log).
        return { summary: await this.getSummary(orderId, tenantId), comped: false };
      }

      // Lot 3 : une seule fonction en base (`offrir_commande`, SECURITY
      // INVOKER : les declencheurs de `orders` s'appliquent). Elle pose les
      // colonnes de l'offert (comp_amount = total + pourboire, auteur derive de
      // la session) sur une commande encore 'pending' et non annulee, et
      // consomme l'autorisation d'un responsable dans la meme transaction.
      const { data: comped, error } = await supabase.rpc('offrir_commande', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
        p_reason: reason,
        p_autorisation: overrideId ?? null,
      });

      if (error) {
        const { code, hint } = error as { code?: string; hint?: string };
        if (hint === 'autorisation_invalide') {
          throw new ServiceError(
            'Validation du responsable expirée ou invalide : redemandez le code.',
            'UNAUTHORIZED',
            error,
          );
        }
        if (code === '42501') {
          throw new ServiceError(
            "Offrir demande le droit Remise ou la validation d'un responsable.",
            'UNAUTHORIZED',
            error,
          );
        }
        throw new ServiceError("Erreur lors de l'offre de la commande", 'INTERNAL', error);
      }
      if (comped !== true) {
        // Zero ligne touchee: soit l'etat n'est plus 'pending' au moment de
        // l'ecriture (partial/refunded, ou un changement concurrent) - une
        // commande deja encaissee en partie doit etre remboursee avant d'etre
        // offerte - soit la commande est annulee.
        throw new ServiceError(
          "Impossible d'offrir une commande annulée ou déjà encaissée en partie",
          'CONFLICT',
        );
      }

      if (order.session_id) {
        // Best-effort: closing the table session must not fail the comp.
        try {
          await createOrderService(supabase).closeSessionIfFullySettled(order.session_id, tenantId);
        } catch (err) {
          logger.error('Failed to close table session after comp', { orderId, tenantId, err });
        }
      }

      return { summary: await this.getSummary(orderId, tenantId), comped: true };
    },

    /**
     * D9 (audit 2026-12-03): annule un offert. Proprietaire ou gerant, et
     * seulement pendant la journee de service ou il a ete fait: la base le
     * verifie (`cancel_comp`) et ecrit le journal d'audit dans la meme
     * transaction. La commande redevient a encaisser. Renvoie false sur un
     * double appui (offert deja annule).
     */
    async cancelComp(orderId: string, tenantId: string, reason: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('cancel_comp', {
        p_order_id: orderId,
        p_tenant_id: tenantId,
        p_reason: reason,
      });
      if (error) {
        const { code, hint } = error as { code?: string; hint?: string };
        if (hint === 'offert_hors_journee') {
          throw new ServiceError(
            "Un offert ne s'annule que pendant la journée de service où il a été fait.",
            'CONFLICT',
            error,
          );
        }
        if (code === '42501') {
          throw new ServiceError(
            'Seuls le propriétaire et le gérant peuvent annuler un offert.',
            'UNAUTHORIZED',
            error,
          );
        }
        if (code === '22023') {
          throw new ServiceError("Motif d'annulation requis", 'VALIDATION', error);
        }
        if (code === 'P0002') throw new ServiceError('Commande introuvable', 'NOT_FOUND', error);
        throw new ServiceError("Erreur lors de l'annulation de l'offert", 'INTERNAL', error);
      }
      return (data as { cancelled?: boolean } | null)?.cancelled === true;
    },
  };
}
