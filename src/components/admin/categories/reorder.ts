import { arrayMove } from '@dnd-kit/sortable';
import type { CategoryWithCount } from './types';

/**
 * Vrai quand `fresh` (nouvelle prop du serveur) contient les memes categories que
 * l'ordre local mais dans un autre ordre: c'est la reponse d'un rafraichissement
 * plus ancien qu'un deplacement deja fait. L'ecran garde alors l'ordre local, il
 * ne recule pas en attendant le dernier rafraichissement.
 */
export function isStaleOrder(fresh: CategoryWithCount[], local: CategoryWithCount[]): boolean {
  if (fresh.length !== local.length) return false;
  const ids = new Set(local.map((c) => c.id));
  if (!fresh.every((c) => ids.has(c.id))) return false;
  return fresh.some((c, i) => c.id !== local[i].id);
}

/**
 * Deplace une categorie et renumerote TOUTE la liste affichee avec une seule
 * convention: la premiere ligne garde la plus petite valeur actuelle de la
 * liste (ou 0), les suivantes ajoutent 1 chacune. Les valeurs restent donc
 * comparables avec les autres pages de la liste paginee et un second
 * deplacement part toujours de l'ordre deja applique.
 */
export function moveCategory(
  categories: CategoryWithCount[],
  oldIndex: number,
  newIndex: number,
): { reordered: CategoryWithCount[]; updates: { id: string; display_order: number }[] } {
  const base = categories.reduce((min, c) => Math.min(min, c.display_order ?? 0), Infinity);
  const start = Number.isFinite(base) ? base : 0;
  const reordered = arrayMove(categories, oldIndex, newIndex).map((cat, i) => ({
    ...cat,
    display_order: start + i,
  }));
  return {
    reordered,
    updates: reordered.map(({ id, display_order }) => ({ id, display_order })),
  };
}
