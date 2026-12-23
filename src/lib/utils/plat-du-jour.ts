/**
 * Plat mis en grand sur l'accueil du menu client. Un petit-dejeuner n'est
 * propose que le matin : il n'y a pas d'horaires par carte, la categorie est
 * reconnue a son nom (defaut 22 du 18/12). Hors du matin : un plat mis en
 * avant qui n'est pas un petit-dejeuner, sinon un plat recent qui n'en est pas
 * un ; s'il ne reste que du petit-dejeuner, il est garde plutot qu'un accueil
 * sans plat.
 */
const PETIT_DEJEUNER = /petit[\s-]*d[ée]j|breakfast/i;

export function choisirPlatDuJour<T extends { category_id?: string | null }>(
  featured: readonly T[],
  recent: readonly T[],
  categoryNameById: ReadonlyMap<string, string>,
  period: 'matin' | 'midi' | 'soir',
): T | null {
  const premier = featured[0] ?? recent[0] ?? null;
  if (period === 'matin' || premier === null) return premier;
  const horsPetitDej = (i: T) =>
    !PETIT_DEJEUNER.test(categoryNameById.get(i.category_id ?? '') ?? '');
  return featured.find(horsPetitDej) ?? recent.find(horsPetitDej) ?? premier;
}
