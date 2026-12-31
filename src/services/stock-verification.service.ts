import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { canAccessFeature } from '@/lib/plans/features';
import { createInventoryService } from '@/services/inventory.service';
import { checkAndNotifyLowStock, notifyDestockRecovered } from '@/services/notification.service';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';

/** Deux nuits : une nuit manquee reste couverte par la suivante. */
const FENETRE_MS = 48 * 3600 * 1000;

export type StockAnomalyKind = 'ecart' | 'vente_non_deduite' | 'annulation_sans_retour';

export interface StockVerificationResult {
  ecart: number;
  vente_non_deduite: number;
  annulation_sans_retour: number;
  restaurants: number;
  /** Ventes jamais deduites que ce passage a deduites. */
  rattrapees: number;
}

interface AnomalyRow {
  tenant_id: string;
  anomalie: StockAnomalyKind;
  objet: string;
}

/**
 * Verificateur de nuit du stock (cas 29), tous les restaurants. Il ecrit une
 * seule chose : la deduction d'une vente qui n'a jamais eu lieu (rattraper).
 * Tout le reste est lu seulement. Ce qui reste anormal part dans Sentry
 * (logger.error), comme les autres alertes de la plateforme.
 */
export function createStockVerificationService(supabase: SupabaseClient) {
  return {
    async run(now: Date): Promise<StockVerificationResult> {
      const { data, error } = await supabase.rpc('verifier_registre_stock', {
        p_depuis: new Date(now.getTime() - FENETRE_MS).toISOString(),
      });
      if (error) throw new Error(`verifier_registre_stock: ${error.message}`);

      const rows = await sansRestaurantsHorsStock(supabase, (data ?? []) as AnomalyRow[]);
      const rattrapees = await rattraper(supabase, rows);
      const restantes = rows.filter((r) => !rattrapees.has(r));
      const result: StockVerificationResult = {
        ecart: restantes.filter((r) => r.anomalie === 'ecart').length,
        vente_non_deduite: restantes.filter((r) => r.anomalie === 'vente_non_deduite').length,
        annulation_sans_retour: restantes.filter((r) => r.anomalie === 'annulation_sans_retour')
          .length,
        restaurants: new Set(restantes.map((r) => r.tenant_id)).size,
        rattrapees: rattrapees.size,
      };

      if (restantes.length > 0) {
        // ponytail: 50 objets suffisent pour enqueter; le reste se relit avec la fonction.
        logger.error('Stock: anomalies detectees par le verificateur de nuit', {
          ...result,
          anomalies: restantes.slice(0, 50),
        });
      } else {
        logger.info('Stock: verificateur de nuit, aucune anomalie');
      }
      return result;
    },
  };
}

/** Un de ces mouvements dit que le produit a ete corrige ou compte a la main. */
const GESTES_MANUELS = ['manual_remove', 'physical_count', 'adjustment', 'opening', 'loss'];

/**
 * Deduit les ventes jamais deduites (destock_order est idempotente). Rien n'est
 * ecrit si un produit de la vente a ete corrige a la main depuis la commande, ou
 * figure dans un inventaire ouvert ou valide depuis : il serait retire deux fois.
 * Une lecture ou une deduction en echec garde l'alerte et n'arrete pas les autres
 * commandes. Rend les lignes rattrapees. Chaque restaurant est traite puis
 * prevenu avant le suivant : une tache coupee ne laisse pas des sorties sans
 * annonce.
 */
async function rattraper(supabase: SupabaseClient, rows: AnomalyRow[]): Promise<Set<AnomalyRow>> {
  const inventory = createInventoryService(supabase);
  const faites = new Set<AnomalyRow>();
  const nonDeduites = rows.filter((r) => r.anomalie === 'vente_non_deduite');

  for (const tenantId of new Set(nonDeduites.map((r) => r.tenant_id))) {
    let nombre = 0;
    for (const row of nonDeduites.filter((r) => r.tenant_id === tenantId)) {
      try {
        if (await produitsDejaCorriges(supabase, row)) continue;
        if ((await inventory.destockOrder(row.objet, tenantId)) === 0) continue;
        faites.add(row);
        nombre++;
        logger.warn('Stock: vente rattrapee par le verificateur de nuit', {
          tenantId,
          orderId: row.objet,
        });
      } catch (error) {
        logger.warn('Stock: rattrapage impossible, alerte gardee', {
          tenantId,
          orderId: row.objet,
          error,
        });
      }
    }
    if (nombre === 0) continue;
    try {
      await notifyDestockRecovered(tenantId, nombre);
      await checkAndNotifyLowStock(tenantId);
    } catch (error) {
      logger.error('Stock: restaurant non prevenu du rattrapage', error, { tenantId, nombre });
    }
  }
  return faites;
}

/**
 * Vrai (on ne rattrape pas) si un produit des plats vendus a ete corrige ou
 * compte depuis la commande, ou si la vente n'a aucun produit connu. Toutes les
 * fiches du plat, tailles et supplements compris : un peu plus large que
 * private.besoins_lignes, donc du cote prudent.
 */
async function produitsDejaCorriges(supabase: SupabaseClient, row: AnomalyRow): Promise<boolean> {
  const order = await supabase
    .from('orders')
    .select('created_at')
    .eq('id', row.objet)
    .eq('tenant_id', row.tenant_id)
    .single();
  if (order.error) throw new Error(`lecture de la commande: ${order.error.message}`);

  const lignes = await supabase
    .from('order_items')
    .select('menu_item_id')
    .eq('order_id', row.objet)
    .eq('tenant_id', row.tenant_id);
  if (lignes.error) throw new Error(`lecture des plats: ${lignes.error.message}`);

  const fiches = await supabase
    .from('recipes')
    .select('ingredient_id')
    .eq('tenant_id', row.tenant_id)
    .in('menu_item_id', [...new Set(lignes.data.map((l) => l.menu_item_id as string))]);
  if (fiches.error) throw new Error(`lecture des fiches: ${fiches.error.message}`);

  const produits = [...new Set(fiches.data.map((f) => f.ingredient_id as string))];
  if (produits.length === 0) return true;

  const [gestes, inventaires] = await Promise.all([
    supabase
      .from('stock_movements')
      .select('id')
      .eq('tenant_id', row.tenant_id)
      .in('ingredient_id', produits)
      .in('movement_type', GESTES_MANUELS)
      .gte('created_at', order.data.created_at)
      .limit(1),
    supabase
      .from('stock_count_lines')
      .select('id, stock_counts!inner(status, committed_at)')
      .eq('tenant_id', row.tenant_id)
      .in('ingredient_id', produits)
      // Ouvert, ou valide depuis la commande (sans ecart, aucun mouvement ecrit).
      .or(`status.eq.open,committed_at.gte."${order.data.created_at}"`, {
        referencedTable: 'stock_counts',
      })
      .limit(1),
  ]);
  const erreur = gestes.error ?? inventaires.error;
  if (erreur) throw new Error(`lecture du stock: ${erreur.message}`);
  return (gestes.data?.length ?? 0) > 0 || (inventaires.data?.length ?? 0) > 0;
}

/**
 * La deduction n'est lancee que pour les formules qui ont le stock
 * (scheduleDestock apres isFeatureEntitled 'canAccessInventory', meme regle
 * canAccessFeature ici). Un restaurant sans ce droit, qui garde ses fiches,
 * n'a donc rien a deduire : ses ventes ne sont pas des anomalies. Ecarts et
 * annulations restent signales pour tous. Lecture des formules en erreur :
 * on leve, la tache passe en erreur dans le moniteur, plutot que d'ecarter
 * des alertes sans bruit. ponytail: droit lu aujourd'hui, pas a la date de la
 * vente (apres un passage a une formule avec stock, les ventes des 48 h
 * precedentes sont deduites).
 */
async function sansRestaurantsHorsStock(
  supabase: SupabaseClient,
  rows: AnomalyRow[],
): Promise<AnomalyRow[]> {
  const ids = [
    ...new Set(rows.filter((r) => r.anomalie === 'vente_non_deduite').map((r) => r.tenant_id)),
  ];
  if (ids.length === 0) return rows;

  const { data, error } = await supabase
    .from('tenants')
    .select('id, subscription_plan, subscription_status, trial_ends_at')
    .in('id', ids);
  if (error) throw new Error(`lecture des formules: ${error.message}`);

  const avecStock = new Set(
    (data ?? [])
      .filter((t) =>
        canAccessFeature(
          'canAccessInventory',
          t.subscription_plan as SubscriptionPlan | null,
          t.subscription_status as SubscriptionStatus | null,
          t.trial_ends_at as string | null,
        ),
      )
      .map((t) => t.id as string),
  );
  return rows.filter((r) => r.anomalie !== 'vente_non_deduite' || avecStock.has(r.tenant_id));
}
