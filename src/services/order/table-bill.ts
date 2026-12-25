import { dueFor } from '../payment.calc';
import { parseLineModifiers } from '@/lib/utils/order-line-display';

/**
 * Ce que le panneau d'une table affiche: les commandes de la visite en cours.
 * Montants en unites MINEURES entieres. L'ecran n'additionne ni ne recalcule
 * rien: il montre `remaining`.
 */
export type TableBillPaymentStatus = 'pending' | 'partial' | 'paid' | 'comp' | 'refunded';

export interface TableBillItem {
  id: string;
  name: string;
  quantity: number;
  modifiers: { name: string }[];
  notes: string | null;
}

export interface TableBillOrder {
  id: string;
  orderNumber: string | null;
  createdAt: string;
  /** Seule une commande sur place peut changer de table. */
  canMove: boolean;
  served: boolean;
  /** Commande QR qu'un serveur doit encore valider. */
  awaitingValidation: boolean;
  paymentStatus: TableBillPaymentStatus;
  items: TableBillItem[];
  /** Total ENREGISTRE (options, taxes, service, remise), sans pourboire. */
  total: number;
  tip: number;
  /** Deja paye, remboursements deduits; null si le registre est illisible. */
  paid: number | null;
  /** Reste a payer; null si le registre est illisible. Jamais devine. */
  remaining: number | null;
}

export interface TableBill {
  /** La plus ancienne d'abord. */
  orders: TableBillOrder[];
  /** Reste a payer de la table; null des qu'une commande est illisible. */
  remaining: number | null;
}

export interface TableOrderRow {
  id: string;
  order_number: string | null;
  created_at: string;
  service_type: string | null;
  status: string;
  awaiting_validation: boolean | null;
  payment_status: string | null;
  total: number | null;
  tip_amount: number | null;
  order_items:
    | {
        id: string;
        item_name: string | null;
        quantity: number | null;
        modifiers: unknown;
        customer_notes: string | null;
      }[]
    | null;
}

export interface TableTenderRow {
  order_id: string;
  amount: number;
  status: string;
}

/**
 * Garde ce qui est a payer (servi ou non) et ce qui n'est pas encore servi.
 * Meme regle que `close_table_session_if_settled`, sans son delai de 2 heures
 * pour une commande payee jamais marquee servie: elle reste visible, reste 0.
 */
export function buildTableBill(
  rows: readonly TableOrderRow[],
  tenders: readonly TableTenderRow[],
): TableBill {
  const orders = rows
    .map((row): TableBillOrder => {
      const paymentStatus = (row.payment_status ?? 'pending') as TableBillPaymentStatus;
      const due = dueFor({
        total: row.total,
        tip_amount: row.tip_amount,
        display_currency: null,
      });
      let paid: number | null = 0;
      let remaining: number | null = 0;
      if (paymentStatus === 'pending') {
        remaining = due;
      } else if (paymentStatus === 'partial') {
        const net = tenders
          .filter((t) => t.order_id === row.id)
          .reduce((sum, t) => {
            if (t.status === 'completed') return sum + Number(t.amount || 0);
            if (t.status === 'refunded') return sum - Number(t.amount || 0);
            return sum;
          }, 0);
        // Payee en partie sans versement lisible: on ne sait pas, on le dit.
        paid = net > 0 ? net : null;
        remaining = net > 0 ? Math.max(0, due - net) : null;
      } else if (paymentStatus === 'paid') {
        paid = due;
      }
      return {
        id: row.id,
        orderNumber: row.order_number,
        createdAt: row.created_at,
        canMove: row.service_type === 'dine_in',
        served: row.status === 'delivered' || row.status === 'served',
        awaitingValidation: row.awaiting_validation === true,
        paymentStatus,
        items: (row.order_items ?? []).map((item) => ({
          id: item.id,
          name: item.item_name || '',
          quantity: item.quantity ?? 0,
          modifiers: parseLineModifiers(item.modifiers).map(({ name }) => ({ name })),
          notes: item.customer_notes,
        })),
        total: Number(row.total || 0),
        tip: Number(row.tip_amount || 0),
        paid,
        remaining,
      };
    })
    .filter((o) => !o.served || o.paymentStatus === 'pending' || o.paymentStatus === 'partial')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  return {
    orders,
    remaining: orders.reduce<number | null>(
      (sum, o) => (sum === null || o.remaining === null ? null : sum + o.remaining),
      0,
    ),
  };
}
