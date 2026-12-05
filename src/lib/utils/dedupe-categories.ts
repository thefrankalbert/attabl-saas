import { normalizeSearch } from '@/lib/utils/normalize-search';

/**
 * Une meme categorie peut exister dans deux cartes ("Entrees" au dejeuner et
 * au diner). La grille d'accueil n'en montre qu'une: on garde la premiere
 * occurrence, comparee sans casse, sans accents, espaces reduits.
 */
export function dedupeCategoriesByName<T extends { name: string }>(categories: T[]): T[] {
  const seen = new Set<string>();
  return categories.filter((cat) => {
    const key = normalizeSearch(cat.name ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
