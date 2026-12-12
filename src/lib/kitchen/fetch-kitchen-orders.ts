import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ItemStatus,
  KDSZoneFilter,
  KitchenOrder,
  KitchenOrderItem,
} from '@/types/admin.types';

/**
 * Lecture de l'ecran cuisine (lot 2 des roles) : les deux vues sans montant,
 * `kitchen_orders` et `kitchen_order_items`. Jamais la table `orders` : un poste
 * de cuisine ne lit ni montant ni `orders.id` (`id` est ici l'identifiant de
 * cuisine). PostgREST ne relie pas deux vues : deux requetes, la seconde
 * filtree par les identifiants de la premiere.
 */
const ORDER_COLUMNS =
  'id, tenant_id, venue_id, order_number, table_number, table_id, status, notes, customer_name, service_type, room_number, preparation_zone, server_id, server_name, created_at, ready_at, delivery_address';
const ITEM_COLUMNS =
  'id, order_id, menu_item_id, quantity, item_name, item_status, course, customer_notes, preparation_zone, held, fired_at, modifiers';

/**
 * Taille d'un lot d'identifiants. Garde l'URL de la seconde requete courte, et
 * la reponse sous le plafond de 1 000 lignes de l'API : 40 commandes laissent
 * 25 lignes par commande en moyenne. Au-dela, voir le controle plus bas.
 */
const ID_CHUNK = 40;
/** Plafond de lignes par reponse de l'API (reglage du projet). */
const API_ROW_CAP = 1000;

/**
 * Borne des tickets ACTIFS : 24 heures glissantes, comme les vues de cuisine.
 * Jamais une heure fixe (minuit, bascule de journee) : un ticket ouvert a 23:50
 * doit rester a l'ecran a 00:10. Partagee par l'ecran cuisine et par la tuile
 * "Tickets a preparer" de l'accueil, qui comptent ainsi les memes tickets.
 */
export function kitchenActiveSince(now = new Date()): string {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
}

interface FetchKitchenOrdersParams {
  tenantId: string;
  statuses: readonly string[];
  /** Borne basse de `created_at` (ISO). */
  since: string;
  ascending: boolean;
  barDisplayEnabled: boolean;
  zoneFilter: KDSZoneFilter;
}

type Row = Record<string, unknown>;

function toItem(oi: Row): KitchenOrderItem {
  const modifiers = Array.isArray(oi.modifiers)
    ? (oi.modifiers as Row[]).map((m) => ({ name: String(m.name ?? '') }))
    : undefined;
  return {
    id: oi.id as string,
    name: (oi.item_name as string) || '',
    quantity: (oi.quantity as number) || 1,
    menu_item_id: (oi.menu_item_id as string | null) ?? undefined,
    customer_notes: (oi.customer_notes as string | null) ?? undefined,
    item_status: (oi.item_status as ItemStatus) || 'pending',
    course: (oi.course as KitchenOrderItem['course']) ?? undefined,
    modifiers,
    preparation_zone: (oi.preparation_zone as KitchenOrderItem['preparation_zone']) || 'kitchen',
    held: (oi.held as boolean | null) ?? false,
    fired_at: (oi.fired_at as string | null) ?? undefined,
  };
}

export async function fetchKitchenOrders(
  supabase: SupabaseClient,
  { tenantId, statuses, since, ascending, barDisplayEnabled, zoneFilter }: FetchKitchenOrdersParams,
): Promise<KitchenOrder[]> {
  let query = supabase
    .from('kitchen_orders')
    .select(ORDER_COLUMNS)
    .eq('tenant_id', tenantId)
    .in('status', statuses)
    .gte('created_at', since)
    .order('created_at', { ascending });

  // Zone : sans affichage bar, tout va sur l'unique ecran. Avec, on filtre.
  if (barDisplayEnabled && zoneFilter === 'kitchen') {
    query = query.in('preparation_zone', ['kitchen', 'mixed']);
  } else if (barDisplayEnabled && zoneFilter === 'bar') {
    query = query.in('preparation_zone', ['bar', 'mixed']);
  }

  const { data: orders, error } = await query;
  if (error) throw error;
  const rows = (orders ?? []) as Row[];
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id as string);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  const itemResults = await Promise.all(
    chunks.map((chunk) =>
      supabase
        .from('kitchen_order_items')
        .select(ITEM_COLUMNS)
        .eq('tenant_id', tenantId)
        .in('order_id', chunk),
    ),
  );
  const itemsByOrder = new Map<string, KitchenOrderItem[]>();
  for (const result of itemResults) {
    if (result.error) throw result.error;
    // Une reponse pleine est une reponse TRONQUEE : des plats manqueraient sur
    // des tickets sans aucun message. Mieux vaut l'etat "non synchronise".
    if ((result.data ?? []).length >= API_ROW_CAP) {
      throw new Error('kitchen_order_items: réponse tronquée au plafond de lignes');
    }
    for (const oi of (result.data ?? []) as Row[]) {
      const key = oi.order_id as string;
      const list = itemsByOrder.get(key);
      if (list) list.push(toItem(oi));
      else itemsByOrder.set(key, [toItem(oi)]);
    }
  }

  return rows.map((r) => ({
    id: r.id as string,
    tenant_id: r.tenant_id as string,
    venue_id: (r.venue_id as string | null) ?? undefined,
    order_number: (r.order_number as string | null) ?? undefined,
    table_number: (r.table_number as string | null) ?? '',
    table_id: (r.table_id as string | null) ?? undefined,
    status: r.status as KitchenOrder['status'],
    notes: (r.notes as string | null) ?? undefined,
    customer_name: (r.customer_name as string | null) ?? undefined,
    service_type: (r.service_type as KitchenOrder['service_type']) ?? undefined,
    room_number: (r.room_number as string | null) ?? undefined,
    delivery_address: (r.delivery_address as string | null) ?? undefined,
    preparation_zone: (r.preparation_zone as KitchenOrder['preparation_zone']) ?? undefined,
    server_id: (r.server_id as string | null) ?? undefined,
    server:
      r.server_id && r.server_name
        ? { id: r.server_id as string, full_name: r.server_name as string }
        : undefined,
    created_at: r.created_at as string,
    ready_at: (r.ready_at as string | null) ?? undefined,
    items: itemsByOrder.get(r.id as string) ?? [],
  }));
}
