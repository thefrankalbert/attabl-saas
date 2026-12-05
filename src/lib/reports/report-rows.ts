// Lecture des lignes renvoyees par les fonctions de rapport (RPC). Pas de
// 'use client' ici: ces fonctions sont aussi appelees depuis du code serveur.

export interface TopItem {
  id: string;
  name: string;
  quantity: number;
  /** `null` sans `reports.money` : la base ne rend aucun montant (lot 2, decision 6). */
  revenue: number | null;
}

export interface CategoryBreakdown {
  category: string;
  revenue: number;
  percentage: number;
}

/** get_top_items : `revenue` est NULL pour qui n'a pas `reports.money`. */
export function parseTopItems(data: unknown): TopItem[] {
  const rawTop = (Array.isArray(data) ? data : []) as {
    item_id: string;
    item_name: string;
    quantity_sold: number;
    revenue: number | null;
  }[];
  return rawTop.map((t) => ({
    id: t.item_id,
    name: t.item_name,
    quantity: Number(t.quantity_sold) || 0,
    revenue: t.revenue === null || t.revenue === undefined ? null : Number(t.revenue) || 0,
  }));
}

/**
 * get_category_breakdown (category, revenue, classe par recette decroissante).
 * Les pourcentages sont un calcul peu couteux sur une poignee de lignes.
 */
export function toCategoryBreakdown(data: unknown): CategoryBreakdown[] {
  const rows = (Array.isArray(data) ? data : []) as { category: string; revenue: number }[];
  const total = rows.reduce((sum, r) => sum + (Number(r.revenue) || 0), 0);
  return rows.map((r) => {
    const revenue = Number(r.revenue) || 0;
    return {
      category: r.category,
      revenue,
      percentage: total > 0 ? Math.round((revenue / total) * 100) : 0,
    };
  });
}
