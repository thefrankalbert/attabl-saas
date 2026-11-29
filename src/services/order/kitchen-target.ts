import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';

/**
 * Ou ecrire un geste de cuisine (lot 2 des roles).
 *
 * L'ecran cuisine ne connait que l'identifiant de cuisine (`orders.kitchen_id`,
 * rendu par la vue `kitchen_orders`) : `orders.id` ouvre les montants au convive
 * et un poste de cuisine ne doit le lire nulle part. Les autres ecrans (fiche
 * commande, salle, caisse) envoient toujours `orders.id`.
 *
 * Regle :
 *   - identifiant de cuisine recu : ecriture par les vues, pour TOUS les postes
 *     (un chef a qui l'on donne les rapports d'argent lit `orders` mais ne
 *     l'ecrit que par les vues) ;
 *   - `orders.id` recu d'un membre qui ecrit la table (`orders.take`) : chemin
 *     d'avant, inchange ;
 *   - `orders.id` recu d'un membre qui n'ecrit pas la table : il est traduit et
 *     ecrit par les vues. Ce chemin est PERMANENT. Il sert un membre qui a
 *     `kitchen.track` sans `orders.take` et qui agit depuis la page Commandes
 *     (un chef a qui le proprietaire donne les rapports d'argent) : apres L2-B
 *     c'est son seul chemin d'ecriture hors de l'ecran cuisine. Il sert aussi
 *     un geste reste en file sur un ancien ecran. Chaque passage laisse la
 *     ligne `cuisine_ecriture_par_vue_depuis_orders_id`.
 */
export interface KitchenTarget {
  /** Le vrai `orders.id`, pour les effets de bord cote serveur (cle de service). */
  orderId: string;
  /** L'identifiant de cuisine, cle des deux vues. */
  kitchenId: string;
  /** `true` : ecrire par `kitchen_orders` / `kitchen_order_items`. */
  viaViews: boolean;
}

/**
 * A appeler APRES le controle du droit, avec le client de service : la lecture
 * est bornee au restaurant dont l'appelant vient de prouver etre membre, et ne
 * rend que deux identifiants. `null` : aucune commande de ce restaurant.
 */
export async function resolveKitchenTarget(
  admin: SupabaseClient,
  tenantId: string,
  receivedId: string,
  canWriteOrders: boolean,
): Promise<KitchenTarget | null> {
  // `receivedId` est un uuid valide par Zod chez l'appelant.
  const { data, error } = await admin
    .from('orders')
    .select('id, kitchen_id')
    .eq('tenant_id', tenantId)
    .or(`id.eq.${receivedId},kitchen_id.eq.${receivedId}`)
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;

  const row = data as { id: string; kitchen_id: string };
  const isKitchenId = row.kitchen_id === receivedId;
  const viaViews = isKitchenId || !canWriteOrders;
  if (viaViews && !isKitchenId) {
    logger.info('cuisine_ecriture_par_vue_depuis_orders_id', { tenantId });
  }
  return { orderId: row.id, kitchenId: row.kitchen_id, viaViews };
}
