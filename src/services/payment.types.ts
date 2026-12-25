import type { PaymentStatus } from '@/types/admin.types';

/**
 * Shared types and constants for the payment service (split / partial / refund
 * tenders, comp). Extracted from payment.service.ts so the factory stays the
 * orchestrator. No behaviour lives here - types and one column list only.
 *
 * MONEY UNITS: every amount here (orders.total, orders.tip_amount,
 * payments.amount, and the derived due/net/completed/refunded) is an integer in
 * the currency's MINOR units. Comparisons and sums are plain integer arithmetic -
 * no per-currency rounding is needed (an integer minor amount is already exact).
 */

/** Minimal order shape needed to compute what is owed and to recompute status. */
export interface PaymentOrderRow {
  id: string;
  total: number | null;
  tip_amount: number | null;
  display_currency: string | null;
  payment_status: string | null;
  paid_at: string | null;
  session_id: string | null;
  status: string | null;
}

/** One tender row from the ledger. */
export interface PaymentTender {
  id: string;
  amount: number;
  method: string;
  status: 'completed' | 'refunded';
  /** Transaction reference from the phone (mobile money); null for cash, card and old rows. */
  reference: string | null;
  /**
   * Cash handed over by the customer for this cash tender, integer minor units;
   * null for other methods, refunds, old rows and when the till did not enter
   * it. Change given back = cashTendered - amount (computed, never stored).
   */
  cashTendered: number | null;
  /** Idempotency key of the gesture that booked this row; null for old rows. */
  clientRequestId: string | null;
  createdBy: string | null;
  createdAt: string;
}

/** Aggregated payment state for an order, derived from the ledger. */
export interface PaymentSummary {
  orderId: string;
  /** Amount owed = total (excl. tip) + tip, in integer minor units. */
  due: number;
  /** Sum of completed tenders. */
  completed: number;
  /** Sum of refunded tenders. */
  refunded: number;
  /** completed - refunded. */
  net: number;
  paymentStatus: PaymentStatus;
  tenders: PaymentTender[];
}

export interface TenderInput {
  amount: number;
  method: string;
  /**
   * Numero de reference de la transaction (telephone), obligatoire pour le
   * mobile money seulement (ordre 2026-12-05 ; carte sans reference, decision
   * du 2026-12-12). La base le verifie (`record_tender`).
   */
  reference?: string | null;
  /** Somme remise par le client (especes), unites mineures ; ignoree sinon. */
  cashTendered?: number | null;
  createdBy?: string | null;
  /**
   * Cle d'idempotence frappee par le client au moment du geste (F5).
   *
   * Sans elle, un retry reseau ou une tablette relancee inserait un SECOND
   * mouvement de caisse: la commande passait 'paid' avec le double encaisse. Un
   * plafond applicatif ne suffit pas - deux requetes concurrentes lisent le meme
   * solde. La garantie est portee par un index unique
   * (tenant_id, client_request_id).
   */
  clientRequestId?: string | null;
  /**
   * Lot 3 : autorisation a usage unique d'un responsable (niveau borne de
   * "Rembourser"), consommee par `record_refund` dans sa transaction.
   */
  overrideId?: string | null;
}

export interface CompInput {
  /** Free-text reason (Zod-validated upstream). */
  reason: string;
  /**
   * Lot 3 : autorisation a usage unique d'un responsable (niveau borne de
   * "Remise"), consommee par `offrir_commande` dans sa transaction. L'auteur
   * (`comped_by`) est derive de la session par la base.
   */
  overrideId?: string | null;
}

/**
 * Result of a comp attempt. `comped` is true when a state transition actually
 * happened; false on an idempotent replay (the order was already 'comp'), which
 * lets the action skip a second audit-log side-effect.
 */
export interface CompResult {
  summary: PaymentSummary;
  comped: boolean;
}

export const ORDER_COLUMNS =
  'id, total, tip_amount, display_currency, payment_status, paid_at, session_id, status';
