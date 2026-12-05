import type { SupabaseClient } from '@supabase/supabase-js';
import { CHART_NEUTRAL, CHART_PALETTE } from '@/lib/design-tokens';
import { parseTopItems, toCategoryBreakdown } from '@/lib/reports/report-rows';

// Pas de 'use client' ici: les fonctions d'un module client ne s'appellent pas
// depuis un composant serveur, et celles-ci sont pures ou prennent un client Supabase.
//
// Securite: tout passe par le client de SESSION de la personne connectee (jamais
// le service_role). Les deux fonctions de rapport sont SECURITY DEFINER et
// verifient l'appartenance au restaurant ; `menu_items` est lu sous RLS avec un
// `tenant_id` explicite.

/** Resultat d'une section: les donnees, ou la raison pour laquelle il n'y en a pas. */
type InsightSection<T> = { status: 'ok'; data: T } | { status: 'forbidden' | 'unavailable' };

export interface CategorySlice {
  key: string;
  name: string;
  /** Unites mineures de la devise. */
  value: number;
  /** Part du total, en pourcentage entier. */
  percent: number;
  fill: string;
  /** Tranche regroupant les categories au-dela de la quatrieme. */
  isOthers?: boolean;
}

export interface TopDish {
  id: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  /** Unites mineures de la devise; null quand la base masque le montant a ce membre. */
  revenue: number | null;
}

export interface DashboardInsights {
  categories: InsightSection<CategorySlice[]> | null;
  topDishes: InsightSection<TopDish[]> | null;
}

const MAX_SLICES = 4;
const TOP_DISHES_SHOWN = 5;
/** Marge de lecture: les boissons sont retirees APRES, il faut en avoir de reste. */
const TOP_ITEMS_FETCH_LIMIT = 50;

/**
 * Au plus 4 tranches + "Autres" (gris neutre, jamais une teinte de la palette).
 * Les pourcentages sont calcules sur le total des lignes; la derniere tranche
 * ("Autres" s'il y en a une) prend le reste de l'arrondi pour que la somme
 * fasse 100. Total nul: aucune tranche.
 */
export function buildCategorySlices(data: unknown, othersLabel: string): CategorySlice[] {
  const rows = toCategoryBreakdown(data).filter((r) => r.revenue > 0);
  const total = rows.reduce((sum, r) => sum + r.revenue, 0);
  if (total <= 0) return [];

  const head = rows.slice(0, MAX_SLICES);
  const tail = rows.slice(MAX_SLICES);
  const slices: CategorySlice[] = head.map((r, i) => ({
    key: `cat-${i}`,
    name: r.category,
    value: r.revenue,
    percent: Math.round((r.revenue / total) * 100),
    fill: CHART_PALETTE[i % CHART_PALETTE.length],
  }));
  if (tail.length > 0) {
    const othersValue = tail.reduce((sum, r) => sum + r.revenue, 0);
    slices.push({
      key: 'cat-others',
      name: othersLabel,
      value: othersValue,
      percent: Math.round((othersValue / total) * 100),
      fill: CHART_NEUTRAL,
      isOthers: true,
    });
  }
  // La somme fait toujours 100: la derniere tranche ("Autres" s'il y en a une)
  // prend le reste de l'arrondi des autres.
  const last = slices[slices.length - 1];
  const rest = 100 - slices.slice(0, -1).reduce((sum, s) => sum + s.percent, 0);
  last.percent = Math.max(0, rest);
  return slices;
}

interface MenuItemLookup {
  id: string;
  image_url: string | null;
  categories: { preparation_zone: string | null } | { preparation_zone: string | null }[] | null;
}

const zoneOf = (row: MenuItemLookup): string | null => {
  const cat = Array.isArray(row.categories) ? row.categories[0] : row.categories;
  return cat?.preparation_zone ?? null;
};

/**
 * Plats les plus commandes: quantites vendues, boissons retirees.
 *  - on ne retire que les lignes dont la categorie est EXPLICITEMENT au 'bar';
 *  - rien n'est retire pour un etablissement de type 'bar' (tout y est boisson);
 *  - une ligne dont la fiche n'est plus lisible (plat supprime) est GARDEE avec le
 *    nom que la fonction de rapport rend, et une pastille a initiales;
 *  - les 5 premieres lignes restantes.
 */
export function selectTopDishes(
  topItems: ReturnType<typeof parseTopItems>,
  lookup: ReadonlyMap<string, MenuItemLookup>,
  establishmentType: string | undefined | null,
): TopDish[] {
  const keepDrinks = establishmentType === 'bar';
  return topItems
    .filter((item) => keepDrinks || zoneOf(lookup.get(item.id) ?? emptyRow(item.id)) !== 'bar')
    .slice(0, TOP_DISHES_SHOWN)
    .map((item) => ({
      id: item.id,
      name: item.name,
      imageUrl: lookup.get(item.id)?.image_url ?? null,
      quantity: item.quantity,
      revenue: item.revenue,
    }));
}

const emptyRow = (id: string): MenuItemLookup => ({ id, image_url: null, categories: null });

const isForbidden = (error: { code?: string } | null | undefined) => error?.code === '42501';

export interface FetchInsightsParams {
  tenantId: string;
  /** Debut inclus, ISO. */
  startIso: string;
  /** Fin INCLUSE, ISO (les fonctions de rapport comparent avec `<=`). */
  endIso: string;
  establishmentType?: string | null;
  othersLabel: string;
  /** Repartition par categorie: exige `reports.money` (decide par l'appelant). */
  wantCategories: boolean;
  /** Plats les plus commandes: exige `reports.money` et `reports.menu` (idem). */
  wantTopDishes: boolean;
}

/**
 * Lit les deux syntheses du tableau de bord. Ne leve jamais: chaque section rend
 * son propre etat. 42501 (droit refuse par la base) = 'forbidden' (la carte est
 * cachee); toute autre erreur = 'unavailable' (texte d'erreur). Le verrou du plan
 * ('locked') est decide AVANT l'appel, jamais deduit d'une erreur.
 */
export async function fetchDashboardInsights(
  supabase: SupabaseClient,
  params: FetchInsightsParams,
): Promise<DashboardInsights> {
  const { tenantId, startIso, endIso, establishmentType, othersLabel } = params;

  const categories = async (): Promise<InsightSection<CategorySlice[]>> => {
    try {
      const { data, error } = await supabase.rpc('get_category_breakdown', {
        p_tenant_id: tenantId,
        p_start_date: startIso,
        p_end_date: endIso,
      });
      if (error) return { status: isForbidden(error) ? 'forbidden' : 'unavailable' };
      return { status: 'ok', data: buildCategorySlices(data, othersLabel) };
    } catch {
      return { status: 'unavailable' };
    }
  };

  const topDishes = async (): Promise<InsightSection<TopDish[]>> => {
    try {
      const { data, error } = await supabase.rpc('get_top_items', {
        p_tenant_id: tenantId,
        p_start_date: startIso,
        p_end_date: endIso,
        p_limit: TOP_ITEMS_FETCH_LIMIT,
      });
      if (error) return { status: isForbidden(error) ? 'forbidden' : 'unavailable' };

      const items = parseTopItems(data);
      const lookup = new Map<string, MenuItemLookup>();
      if (items.length > 0) {
        const { data: rows, error: lookupError } = await supabase
          .from('menu_items')
          .select('id, image_url, categories(preparation_zone)')
          .eq('tenant_id', tenantId)
          .in(
            'id',
            items.map((i) => i.id),
          );
        // Lecture des fiches en echec: on garde les lignes telles quelles (nom de
        // la fonction de rapport, pastille a initiales) plutot que de cacher la carte.
        if (!lookupError) {
          for (const row of (rows ?? []) as unknown as MenuItemLookup[]) lookup.set(row.id, row);
        }
      }
      return { status: 'ok', data: selectTopDishes(items, lookup, establishmentType) };
    } catch {
      return { status: 'unavailable' };
    }
  };

  const [cat, dishes] = await Promise.all([
    params.wantCategories ? categories() : Promise.resolve(null),
    params.wantTopDishes ? topDishes() : Promise.resolve(null),
  ]);
  return { categories: cat, topDishes: dishes };
}
