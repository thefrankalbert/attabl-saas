import { browserStorage } from '@/lib/browser-storage';
import type { TrackedLineModifier } from '@/lib/utils/order-line-display';

// --- Types --------------------------------------------------

// Shape returned by the get_orders_for_tracking RPC (non-PII columns only).
interface TrackedClientItemRow {
  item_name: string;
  item_name_en?: string | null;
  quantity: number;
  /** NULL plus de 24 heures apres la commande (lot 2 des roles, C.8). */
  price_at_order: number | null;
  menu_item_id?: string | null;
  image_url?: string | null;
  modifiers?: unknown;
  customer_notes?: string | null;
}

export interface TrackedClientRow {
  id: string;
  order_number: string;
  status: string;
  /** NULL plus de 24 heures apres la commande (lot 2 des roles, C.8). */
  total: number | null;
  tip_amount: number | null;
  table_number: string | null;
  created_at: string;
  service_type: string | null;
  order_items: TrackedClientItemRow[] | null;
}

interface OrderItem {
  name: string;
  name_en?: string;
  quantity: number;
  price: number;
  menu_item_id?: string;
  image_url?: string | null;
  modifiers: TrackedLineModifier[];
  notes: string | null;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  status: string;
  total: number;
  tip_amount: number;
  /**
   * Vrai quand la base n'a pas rendu les montants (commande de plus de 24
   * heures) : l'ecran montre les plats sans prix, jamais un "0".
   */
  amountsHidden: boolean;
  table_number: string | null;
  items: OrderItem[];
  created_at: string;
  service_type: string | null;
}

// Grand total actually paid (the stored `total` excludes the tip, which is a
// separate column - mirror the order detail / tracking screens).
export function grandTotal(o: { total: number; tip_amount: number }): number {
  return o.total + o.tip_amount;
}

export interface ClientOrdersProps {
  tenantSlug: string;
  tenantId: string;
  currency?: string;
  /** When true, shows terminal orders (history) instead of active ones */
  showHistory?: boolean;
}

// --- Constants ----------------------------------------------

export const ACTIVE_STATUSES = new Set(['pending', 'confirmed', 'preparing', 'ready']);
export const TERMINAL_STATUSES = new Set(['delivered', 'served', 'completed', 'cancelled']);

// Plafond du nombre d'ids de commande envoyes au RPC get_orders_for_tracking,
// qui refuse au-dela (borne posee contre une amplification mesuree en prod:
// 20000 ids acceptes, 4,5 s de CPU Postgres par requete, sans rate limiting
// puisque l'appel part du navigateur droit sur l'API REST).
//
// On borne a la LECTURE et pas a l'ecriture, volontairement: la liste complete
// reste en localStorage, parce que useClientSettings affiche au client son
// nombre total de commandes passees. L'elaguer rognerait ce compteur. Borner
// ici protege le RPC sans rien retirer a l'interface, et les clients fideles
// qui ont deja une liste plus longue restent servis (les plus recentes).
const MAX_TRACKED_ORDER_IDS = 200;

// --- Helpers ------------------------------------------------

export function getStoredOrderIds(tenantSlug: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    // Namespaced per tenant so customers who order from multiple ATTABL
    // restaurants on the same device don't see ID leak across tenants.
    const parsed = JSON.parse(browserStorage.getItem(`attabl_${tenantSlug}_order_ids`) || '[]');
    if (!Array.isArray(parsed)) return [];
    // Les plus recentes sont en fin de liste (push a la commande).
    return parsed.slice(-MAX_TRACKED_ORDER_IDS);
  } catch {
    return [];
  }
}
