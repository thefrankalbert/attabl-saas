import type { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import { callRecordTender } from '@/services/payment.record-tender';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * - 'paid': the money is booked (now, or by an earlier attempt).
 * - 'partial': what the customer gave is booked, and does not cover the bill
 *   (sale sent later, prices went up): `due` remains.
 * - 'not_payable': the order cannot be paid (cancelled, offered): nothing to retry.
 * - 'failed': the payment could not be booked (DB error): retryable, the route
 *   answers 503 so an outbox replay keeps the sale and tries again.
 */
export type PosPaymentOutcome = 'paid' | 'partial' | 'not_payable' | 'failed';

/**
 * Outcome plus, for a definitive refusal, the reason the cashier can act on
 * (e.g. a transaction reference already used): the order went to the kitchen
 * unpaid, the till must say why.
 */
export interface PosPaymentResult {
  outcome: PosPaymentOutcome;
  reason?: string;
  /**
   * The sale was already paid with ANOTHER method than the one just sent. The
   * ledger keeps the first one: the till must say it, or the evening count is
   * wrong without anyone knowing.
   */
  recordedMethod?: string;
  /** Still to collect ('partial' only), integer minor units. */
  due?: number;
  /** Received above the bill (prices went down), integer minor units. */
  excess?: number;
  /** Booked above what was received (first answer lost), integer minor units. */
  overbooked?: number;
}

/** An order settled earlier, with the method booked then; null if not settled. */
async function readSettledOrder(
  supabase: AdminClient,
  orderId: string,
  tenantId: string,
  sentMethod: string,
): Promise<PosPaymentResult | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('payment_status, payment_method')
    .eq('id', orderId)
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) {
    logger.error('POS order: replayed payment state unreadable', error, { orderId });
    return { outcome: 'failed' };
  }
  if (data?.payment_status !== 'paid') return null;
  return data.payment_method && data.payment_method !== sentMethod
    ? { outcome: 'paid', recordedMethod: data.payment_method }
    : { outcome: 'paid' };
}

/** The sale is already booked under its key: what the ledger holds against what was received. */
async function readBookedGap(
  supabase: AdminClient,
  tenantId: string,
  clientRequestId: string | null,
  collected: number,
): Promise<Pick<PosPaymentResult, 'excess' | 'overbooked'> | null> {
  if (!clientRequestId) return null;
  const { data, error } = await supabase
    .from('payments')
    .select('amount')
    .eq('tenant_id', tenantId)
    .eq('client_request_id', clientRequestId)
    .maybeSingle();
  if (error || data?.amount == null) {
    logger.error('POS order: booked amount unreadable', error, { clientRequestId });
    return null;
  }
  const gap = collected - Number(data.amount);
  return gap > 0 ? { excess: gap } : gap < 0 ? { overbooked: -gap } : {};
}

/**
 * Records a cash-desk payment of the REMAINING balance of an order that already
 * exists, and says how it ended, so the route can tell the cashier the truth.
 *
 * One database transaction (`record_tender`, audit 2026-12-03 constat 3.2):
 * ledger row, payment status, paid_at, payment method and table release land
 * together or not at all. There is no "paid without ledger row" state to undo
 * any more.
 *
 * Idempotent: the sale's `client_request_id` is the ledger key (unique in
 * base), so a replay or a deduplicated retry finds the original row and books
 * nothing. Only a still-'pending' order is booked (`requirePending`): an order
 * already partly paid elsewhere is reported 'not_payable', never finished
 * here with the remaining balance.
 *
 * The route already checked the session and `orders.pay`: it acts with the
 * service role and names the member who took the money. `reference` is the
 * transaction reference typed from the phone for mobile money (validated by
 * the route schema, re-checked by the database; null for cash and card).
 * `cashTendered` is the cash handed over (cash only, receipt information; the
 * database ignores an inconsistent value, it never blocks the sale).
 *
 * `collected` is what the customer really gave, for a sale sent later: never
 * booked above it nor above the bill. Null = the remaining balance.
 *
 * Fulfillment is not touched: every POS order goes to the kitchen ('pending').
 */
export async function applyPosPayment(
  supabase: AdminClient,
  orderId: string,
  tenantId: string,
  paymentMethod: string,
  createdBy: string | null = null,
  clientRequestId: string | null = null,
  reference: string | null = null,
  cashTendered: number | null = null,
  collected: number | null = null,
): Promise<PosPaymentResult> {
  const book = (amount: number | null) =>
    callRecordTender(supabase, {
      orderId,
      tenantId,
      amount,
      method: paymentMethod,
      createdBy,
      clientRequestId,
      requirePending: true,
      reference,
      cashTendered,
    });
  try {
    const result = await book(collected).catch((err: unknown) => {
      // More received than the bill: settle it, the excess is said to the cashier.
      const hint =
        err instanceof ServiceError && (err.details as { hint?: string } | undefined)?.hint;
      if (collected !== null && hint === 'payments_bound_balance') return book(null);
      throw err;
    });
    if (result.payment_status === 'paid') {
      // Nothing booked now: an earlier attempt did it, maybe with another method.
      const settled = result.inserted
        ? null
        : await readSettledOrder(supabase, orderId, tenantId, paymentMethod);
      const excess = result.inserted && collected !== null ? collected - result.net : 0;
      return settled ?? { outcome: 'paid', ...(excess > 0 ? { excess } : {}) };
    }
    // Our own row (new, or found again by its key) does not cover the bill.
    if (collected !== null && result.payment_id && result.payment_status === 'partial') {
      return { outcome: 'partial', due: result.due - result.net };
    }
    // Not booked: partly paid or otherwise settled by another gesture.
    return { outcome: result.inserted ? 'failed' : 'not_payable' };
  } catch (err) {
    // Sale already booked under this key with another method (lost answer, then
    // the cashier picked another one): the money is in, never ask for it again.
    if (
      err instanceof ServiceError &&
      (err.details as { hint?: string } | undefined)?.hint === 'cle_autre_geste'
    ) {
      const settled = await readSettledOrder(supabase, orderId, tenantId, paymentMethod);
      if (settled?.outcome === 'paid' && collected !== null) {
        const gap = await readBookedGap(supabase, tenantId, clientRequestId, collected);
        return gap ? { ...settled, ...gap } : { outcome: 'failed' };
      }
      if (settled) return settled;
    }
    if (err instanceof ServiceError && err.code !== 'INTERNAL') {
      // Cancelled, offered, unknown method, reference refused, out of reach:
      // a definitive answer, with its reason for the cashier.
      return { outcome: 'not_payable', reason: err.message };
    }
    logger.error('POS order: payment not recorded', err, { orderId });
    return { outcome: 'failed' };
  }
}
