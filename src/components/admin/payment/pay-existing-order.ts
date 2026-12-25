import { submitOrder } from '@/lib/offline/submit-order';
import type { OutboxDetail } from '@/lib/offline/outbox';

export type PayExistingOutcome =
  | { kind: 'paid' }
  /** The order was already settled (double tap, another cashier): nothing taken twice. */
  | { kind: 'alreadySettled' }
  /** Offline: durably queued, replayed (deduplicated) when the network returns. */
  | { kind: 'queued' }
  | { kind: 'error'; message: string };

/**
 * Settles an existing order (OFF-05). It used to call actionMarkOrderPaid
 * directly, outside the outbox: a network cut failed it with a red toast while
 * the cashier already held the money, and the table stayed open. The idempotent
 * endpoint queues offline and dedupes on replay - essential since markPaid
 * writes to the payments ledger. The caller keeps `clientRequestId` until the
 * payment went through, so a second tap after a failure replays the same key
 * instead of collecting twice. `tipMinor` is in integer MINOR units.
 * `reference` is the transaction reference typed from the phone or the card
 * terminal (required for every method but cash). `cashTenderedMinor` is the
 * cash handed over by the customer (cash only, integer minor units, receipt
 * information): it travels in the queued body like the rest. `expectedMinor`
 * is the amount the screen asked for: the server refuses if it changed.
 */
export async function payExistingOrder(
  orderId: string,
  method: string,
  tipMinor: number | undefined,
  clientRequestId: string,
  reference?: string,
  cashTenderedMinor?: number,
  detail?: OutboxDetail,
  expectedMinor?: number,
): Promise<PayExistingOutcome> {
  const result = await submitOrder({
    endpoint: '/api/orders/mutations',
    clientRequestId,
    detail,
    body: { type: 'pay', orderId, method, tipMinor, reference, cashTenderedMinor, expectedMinor },
  });
  if (result.status === 'rejected' || result.status === 'failed') {
    return { kind: 'error', message: result.error };
  }
  if (result.status === 'queued') return { kind: 'queued' };
  return (result.data as { paid?: boolean } | null)?.paid === false
    ? { kind: 'alreadySettled' }
    : { kind: 'paid' };
}
