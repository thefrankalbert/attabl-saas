import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';
import {
  PAYMENT_REFERENCE_INVALID_MESSAGE,
  PAYMENT_REFERENCE_REQUIRED_MESSAGE,
  PAYMENT_REFERENCE_USED_MESSAGE,
} from '@/lib/validations/payment-reference.schema';

/** Same gesture key replayed with another amount or method (hint `cle_autre_geste`). */
export const OTHER_GESTURE_MESSAGE =
  'Ce geste est déjà enregistré avec un autre montant ou un autre moyen. Vérifiez les paiements de la commande.';

/** Answer of the `record_tender` database function. */
export interface RecordTenderResult {
  inserted: boolean;
  /** The ledger row of this gesture, new or found by its key; null when none. */
  payment_id: string | null;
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
  /**
   * Transaction reference typed from the phone (mobile money). Required by the
   * database for mobile money only, ignored for cash and card (migration
   * 20261212120000, owner decision 2026-12-12).
   */
  reference?: string | null;
  /**
   * Cash handed over by the customer for THIS cash tender, integer minor units
   * (migration 20261213140000). Receipt information only: the database keeps
   * it for cash when it covers the amount actually booked, and ignores it
   * (NULL) otherwise - it never blocks a tender.
   */
  cashTendered?: number | null;
}

/**
 * Refusal of the transaction reference by `record_tender` (directly or through
 * `encaisser_commande`), as a definitive answer the cashier can act on. A
 * duplicate is a CONFLICT, never a transient error: the offline outbox must not
 * replay it forever.
 */
export function paymentReferenceServiceError(
  hint: string | undefined,
  cause: unknown,
): ServiceError | null {
  if (hint === 'reference_manquante') {
    return new ServiceError(PAYMENT_REFERENCE_REQUIRED_MESSAGE, 'VALIDATION', cause);
  }
  if (hint === 'reference_invalide') {
    return new ServiceError(PAYMENT_REFERENCE_INVALID_MESSAGE, 'VALIDATION', cause);
  }
  if (hint === 'reference_deja_utilisee') {
    return new ServiceError(PAYMENT_REFERENCE_USED_MESSAGE, 'CONFLICT', cause);
  }
  return null;
}

/**
 * Calls `record_tender` (migrations 20261204130100 and 20261212120000): ledger
 * row with its transaction reference, payment status,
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
    p_reference: call.reference ?? null,
    // Envoyee seulement si saisie (sinon la fonction SQL prend NULL). Le code lit
    // aussi cash_tendered : la migration 20261213140000 passe AVANT le code.
    ...(call.cashTendered != null ? { p_cash_tendered: call.cashTendered } : {}),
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
    if (hint === 'cle_autre_geste') {
      throw new ServiceError(OTHER_GESTURE_MESSAGE, 'VALIDATION', error);
    }
    if (hint === 'moyen_non_autorise') {
      throw new ServiceError(MERCHANT_ONLY_MESSAGE, 'UNAUTHORIZED', error);
    }
    const referenceError = paymentReferenceServiceError(hint, error);
    if (referenceError) throw referenceError;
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
    payment_id: row.payment_id ?? null,
    payment_status: row.payment_status ?? null,
    due: Number(row.due ?? 0),
    net: Number(row.net ?? 0),
    status: row.status ?? null,
  };
}
