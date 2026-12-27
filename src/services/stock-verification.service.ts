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

/** Un de ces mouvements dit que le stock a ete corrige ou compte a la main. */
const GESTES_MANUELS = ['manual_remove', 'physical_count', 'adjustment', 'opening'];

/**
 * Deduit les ventes jamais deduites (destock_order est idempotente). Rien n'est
 * ecrit si le restaurant a touche a son stock a la main depuis la commande, s'il
 * a valide un inventaire depuis, ou s'il compte en ce moment : la sortie serait
 * retiree deux fois. Une lecture ou
 * une deduction en echec garde l'alerte et n'arrete pas les autres commandes.
 * Rend les lignes rattrapees et previent chaque restaurant concerne.
 */
async function rattraper(supabase: SupabaseClient, rows: AnomalyRow[]): Promise<Set<AnomalyRow>> {
  const inventory = createInventoryService(supabase);
  const faites = new Set<AnomalyRow>();
  const parRestaurant = new Map<string, number>();

  for (const row of rows.filter((r) => r.anomalie === 'vente_non_deduite')) {
    try {
      if (await stockToucheALaMain(supabase, row)) continue;
      if ((await inventory.destockOrder(row.objet, row.tenant_id)) === 0) continue;
      faites.add(row);
      parRestaurant.set(row.tenant_id, (parRestaurant.get(row.tenant_id) ?? 0) + 1);
      logger.warn('Stock: vente rattrapee par le verificateur de nuit', {
        tenantId: row.tenant_id,
        orderId: row.objet,
      });
    } catch (error) {
      logger.warn('Stock: rattrapage impossible, alerte gardee', {
        tenantId: row.tenant_id,
        orderId: row.objet,
        error,
      });
    }
  }

  for (const [tenantId, nombre] of parRestaurant) {
    try {
      await notifyDestockRecovered(tenantId, nombre);
      await checkAndNotifyLowStock(tenantId);
    } catch (error) {
      logger.error('Stock: restaurant non prevenu du rattrapage', error, { tenantId, nombre });
    }
  }
  return faites;
}

async function stockToucheALaMain(supabase: SupabaseClient, row: AnomalyRow): Promise<boolean> {
  const order = await supabase
    .from('orders')
    .select('created_at')
    .eq('id', row.objet)
    .eq('tenant_id', row.tenant_id)
    .single();
  if (order.error) throw new Error(`lecture de la commande: ${order.error.message}`);

  const [gestes, inventaires] = await Promise.all([
    supabase
      .from('stock_movements')
      .select('id')
      .eq('tenant_id', row.tenant_id)
      .in('movement_type', GESTES_MANUELS)
      .gte('created_at', order.data.created_at)
      .limit(1),
    supabase
      .from('stock_counts')
      .select('id')
      .eq('tenant_id', row.tenant_id)
      // Ouvert, ou valide depuis la commande (sans ecart, aucun mouvement ecrit).
      .or(`status.eq.open,committed_at.gte."${order.data.created_at}"`)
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
 * vente (un changement de formule dans les 48 h peut fausser une nuit).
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
