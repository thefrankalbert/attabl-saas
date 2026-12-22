/**
 * Plat mis en grand sur l'accueil du menu client. Un petit-dejeuner n'est
 * propose que le matin : il n'y a pas d'horaires par carte, la categorie est
 * reconnue a son nom (defaut 22 du 18/12). S'il ne reste que du
 * petit-dejeuner, il est garde plutot qu un accueil sans plat.
 */
const PETIT_DEJEUNER = /petit[\s-]*d[ée]j|breakfast/i;

export function choisirPlatDuJour<T extends { category_id?: string | null }>(
  featured: readonly T[],
  recent: readonly T[],
  categoryNameById: ReadonlyMap<string, string>,
  period: 'matin' | 'midi' | 'soir',
): T | null {
  const candidats = featured.length > 0 ? featured : recent;
  if (candidats.length === 0) return null;
  if (period === 'matin') return candidats[0];
  const horsPetitDej = candidats.find(
    (i) => !PETIT_DEJEUNER.test(categoryNameById.get(i.category_id ?? '') ?? ''),
  );
  return horsPetitDej ?? candidats[0];
}
