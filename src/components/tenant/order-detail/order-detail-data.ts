/** Donnees et statuts de la page de suivi d'une commande (vitrine). */

import type { TrackedLineModifier } from '@/lib/utils/order-line-display';

interface DetailItem {
  name: string;
  quantity: number;
  price: number;
  menu_item_id?: string | null;
  image_url?: string | null;
  modifiers: TrackedLineModifier[];
  notes: string | null;
}

export interface OrderDetailData {
  id: string;
  order_number: string;
  table_number: string | null;
  status: string;
  total: number;
  subtotal: number | null;
  tip_amount: number;
  tax_amount: number;
  service_charge_amount: number;
  discount_amount: number;
  /**
   * Vrai quand la base n'a pas rendu les montants (commande de plus de 24
   * heures, lot 2 des roles C.8) : plats sans prix, jamais un "0".
   */
  amountsHidden: boolean;
  created_at: string;
  items: DetailItem[];
}

// Shape returned by the get_orders_for_tracking RPC (non-PII columns only).
export interface TrackedDetailRow {
  id: string;
  order_number: string;
  table_number: string | null;
  status: string;
  /** NULL plus de 24 heures apres la commande. */
  total: number | null;
  subtotal: number | null;
  tip_amount: number | null;
  tax_amount: number | null;
  service_charge_amount: number | null;
  discount_amount: number | null;
  created_at: string;
  order_items: Array<{
    item_name: string;
    quantity: number;
    /** NULL plus de 24 heures apres la commande. */
    price_at_order: number | null;
    menu_item_id: string | null;
    image_url: string | null;
    modifiers?: unknown;
    customer_notes?: string | null;
  }> | null;
}

/** Lignes entre le sous-total et le total : libelle (cle `tenant`) et montant signe. */
export function amountLines(
  order: Pick<
    OrderDetailData,
    'total' | 'tip_amount' | 'tax_amount' | 'service_charge_amount' | 'discount_amount'
  >,
  subtotal: number,
) {
  const { service_charge_amount: service, tax_amount: tax, discount_amount: discount } = order;
  const lines = [
    { key: 'serviceCharge', amount: service },
    { key: 'tax', amount: tax },
    { key: 'discount', amount: -discount },
    // Ancienne commande sans detail : l'ecart reste ecrit, la somme fait le total.
    { key: 'receiptAdjustments', amount: order.total - subtotal - service - tax + discount },
    { key: 'tip', amount: order.tip_amount },
  ] as const;
  return lines.filter(({ amount }) => Math.abs(amount) >= 0.005);
}

/**
 * Libelle i18n par statut REEL de la commande.
 *
 * POURQUOI CETTE TABLE EXISTE. Cette page n'avait que DEUX etats: annulee, ou
 * tout le reste. Une commande qui venait d'etre passee ('pending') affichait
 * donc "Commande servie" avec une coche verte et le badge "Terminee". Le
 * convive lisait que son plat etait deja servi alors que la cuisine ne l'avait
 * pas encore vu, et il n'avait aucun moyen de savoir ou en etait sa commande.
 * Les sept statuts de `orders_status_check` sont couverts ici, et les cles
 * i18n existaient deja toutes (fr-FR et en-US).
 */
export const CLES_LIBELLE_STATUT: Record<string, string> = {
  pending: 'statusPending',
  confirmed: 'statusConfirmed',
  preparing: 'statusPreparing',
  ready: 'statusReady',
  delivered: 'statusDelivered',
  served: 'statusServed',
  cancelled: 'statusCancelled',
};

/** Statuts terminaux ou la commande a bien ete remise au convive. */
export const STATUTS_SERVIS = new Set(['served', 'delivered']);
