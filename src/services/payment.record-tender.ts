import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';

/** Answer of the `record_tender` database function. */
export interface RecordTenderResult {
  inserted: boolean;
  payment_status: string | null;
  due: number;
  net: number;
  status: string | null;
}

interface RecordTenderCall {
  orderId: string;
  tenantId: string;
  /** Integer MINOR units; null = the remaining balance (cash desk path). */
  amount: number | null;
  method: string;
  createdBy?: string | null;
  clientRequestId?: string | null;
  /** Cash desk: book only a still-'pending' order (never finish someone else's). */
  requirePending?: boolean;
  /** Tip ADDED at the till, integer minor units, booked under the same lock. */
  tipAdded?: number;
}

/**
 * Calls `record_tender` (migration 20261204130100): ledger row, payment status,
 * paid_at, payment method and table release in ONE transaction, under the order
 * lock. The only tender path of the app (fiche commande, caisse, ardoises).
 *
 * For a signed-in member the database answers only `inserted` and
 * `payment_id` (its read of the order goes through RLS): read the state
 * through the member's own client afterwards. The service role (cash desk
 * route) also gets the payment status.
 *
 * Errors are mapped to what the cashier can act on. Anything unknown stays
 * INTERNAL: nothing was booked (the transaction rolled back), so a retry can
 * never collect twice.
 */
export async function callRecordTender(
  supabase: SupabaseClient,
  call: RecordTenderCall,
): Promise<RecordTenderResult> {
  const { data, error } = await supabase.rpc('record_tender', {
    p_order_id: call.orderId,
    p_tenant_id: call.tenantId,
    p_amount: call.amount,
    p_method: call.method,
    p_client_request_id: call.clientRequestId ?? null,
    p_created_by: call.createdBy ?? null,
    p_require_pending: call.requirePending === true,
    p_tip_ajout: call.tipAdded ?? 0,
  });

  if (error) {
    const { code, hint } = error as { code?: string; hint?: string };
    if (hint === 'payments_bound_balance') {
      throw new ServiceError('Montant supérieur au solde du', 'VALIDATION', error);
    }
    if (hint === 'commande_annulee') {
      throw new ServiceError("Impossible d'encaisser une commande annulée", 'CONFLICT', error);
    }
    if (hint === 'commande_offerte') {
      throw new ServiceError(
        "Impossible d'encaisser une commande offerte. Le propriétaire ou le gérant peut annuler l'offert pendant la journée.",
        'CONFLICT',
        error,
      );
    }
    if (hint === 'cle_autre_commande') {
      throw new ServiceError(
        'Ce geste a déjà servi à encaisser une autre commande',
        'CONFLICT',
        error,
      );
    }
    if (hint === 'moyen_non_autorise') {
      throw new ServiceError(MERCHANT_ONLY_MESSAGE, 'UNAUTHORIZED', error);
    }
    if (hint === 'payments_moyen_inconnu') {
      throw new ServiceError('Moyen de paiement non accepte', 'VALIDATION', error);
    }
    if (code === '22023') {
      throw new ServiceError("Le paiement n'a pas pu être enregistré", 'VALIDATION', error);
    }
    if (code === '42501') {
      throw new ServiceError("Vous n'avez pas le droit d'encaisser", 'UNAUTHORIZED', error);
    }
    if (code === 'P0002') {
      throw new ServiceError('Commande introuvable', 'NOT_FOUND', error);
    }
    throw new ServiceError("Erreur lors de l'enregistrement du paiement", 'INTERNAL', error);
  }

  const row = (data ?? {}) as Partial<RecordTenderResult>;
  return {
    inserted: row.inserted === true,
    payment_status: row.payment_status ?? null,
    due: Number(row.due ?? 0),
    net: Number(row.net ?? 0),
    status: row.status ?? null,
  };
}
