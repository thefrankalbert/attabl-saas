/**
 * Pourcentage d'avancement entier (0 a 100), arrondi a l'inferieur: 100 seulement quand tout est fait de `done` sur `total`. Sans total
 * (zero ou invalide), il n'y a rien a mesurer: la fonction rend `null` et
 * l'ecran n'affiche aucune barre plutot qu'un faux 0 % ou 100 %.
 */
export function progressPercent(done: number, total: number): number | null {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.floor((done * 100) / total)));
}
