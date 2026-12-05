// Types commandes & tarification pour l'administration multi-tenant ATTABL SaaS

import type {
  CurrencyCode,
  Course,
  ItemStatus,
  OrderPreparationZone,
  OrderStatus,
  PaymentStatus,
  PreparationZone,
  ServiceType,
} from './enums.types';

type PaymentMethod =
  'cash' | 'card' | 'wave' | 'orange_money' | 'moov_money' | 'mtn_momo' | 'free_money';

export interface OrderItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
  menu_item_id?: string;
  notes?: string;
  // --- Production upgrade --------------------------------
  customer_notes?: string;
  item_status?: ItemStatus;
  course?: Course;
  modifiers?: Array<{ name: string; price: number }>;
  // --- Preparation zone (denormalized from category) ----
  preparation_zone?: PreparationZone;
  // --- KDS fire/hold (coursing) --------------------------
  held?: boolean;
  fired_at?: string;
}

export interface Order {
  id: string;
  tenant_id: string;
  order_number?: string;
  table_number: string;
  total_price: number; // mapped from DB column `total`
  /** Solde restant (unites mineures), renseigne seulement pour une note payee en partie. */
  amount_due?: number;
  total?: number;
  total_amount?: number;
  status: OrderStatus;
  created_at: string;
  /** Instant ou la commande est passee a "prete" (pose par un declencheur, NULL sinon). */
  ready_at?: string | null;
  venue_id?: string;
  table_id?: string;
  items?: OrderItem[];
  notes?: string;
  customer_name?: string;
  customer_phone?: string;
  // --- Service type & metadata ---------------------------
  service_type?: ServiceType;
  room_number?: string;
  delivery_address?: string;
  // --- Financial breakdown -------------------------------
  subtotal?: number;
  tax_amount?: number;
  service_charge_amount?: number;
  discount_amount?: number;
  tip_amount?: number;
  // --- Payment tracking ---------------------------------
  payment_method?: PaymentMethod;
  payment_status?: PaymentStatus;
  paid_at?: string;
  // --- Comp / offert (order closed for free) ------------
  /** D5: QR order held until a waiter validates it (hidden from the kitchen). */
  awaiting_validation?: boolean;
  is_comp?: boolean;
  comp_reason?: string;
  comp_amount?: number;
  house_account_id?: string;
  // --- Currency -----------------------------------------
  display_currency?: CurrencyCode;
  // --- Coupon --------------------------------------------
  coupon_id?: string;
  // --- Preparation zone routing ------------------------
  preparation_zone?: OrderPreparationZone;
  // Waiter assignment
  server_id?: string;
  cashier_id?: string;
  assigned_to?: string;
  server?: { id: string; full_name: string; postes: string[] };
}

// --- Pricing -----------------------------------------------
export interface PricingBreakdown {
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  discountAmount: number;
  total: number;
}

// --- Ecran cuisine (lot 2) ---------------------------------
// Ce que lisent les vues `kitchen_orders` et `kitchen_order_items` : ni montant
// ni `orders.id` (`id` est l'identifiant de cuisine). `Order` reste assignable
// a `KitchenOrder` : l'impression d'un ticket depuis la fiche commande marche.
export type KitchenOrderItem = Omit<OrderItem, 'price' | 'modifiers'> & {
  modifiers?: Array<{ name: string }>;
};

export type KitchenOrder = Pick<
  Order,
  | 'id'
  | 'tenant_id'
  | 'order_number'
  | 'table_number'
  | 'status'
  | 'created_at'
  // Pose par un declencheur au passage a "pret": sert a la pastille "prete depuis".
  | 'ready_at'
  | 'venue_id'
  | 'table_id'
  | 'notes'
  | 'customer_name'
  | 'service_type'
  | 'room_number'
  // Imprimee sur le ticket de cuisine d'une commande en livraison.
  | 'delivery_address'
  | 'preparation_zone'
  | 'server_id'
> & {
  items?: KitchenOrderItem[];
  server?: { id: string; full_name: string };
};
