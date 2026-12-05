import { getServiceDayStart } from '@/lib/service-day';

/** Periodes du selecteur de l'en-tete (`?range=`). */
export type DashboardRange = 'today' | 'yesterday' | '7d' | '30d';

export interface DashboardRangeBounds {
  /** Premier instant de la periode (inclus). */
  start: Date;
  /** Premier instant APRES la periode (exclu). */
  endExclusive: Date;
}

/**
 * Bornes d'une periode du tableau de bord, en journees de SERVICE du restaurant
 * (fuseau + heure de bascule `dayOffsetMs`, lue par `fetchServiceDayOffsetMs`).
 * Une seule fonction pour les statistiques et les syntheses: les deux parlent de
 * la meme periode.
 *
 *   today      journee de service en cours, jusqu'a maintenant ;
 *   yesterday  la journee de service precedente, entiere ;
 *   7d / 30d   6 / 29 journees avant celle-ci, jusqu'a maintenant.
 *
 * La fin est EXCLUE ici. Les fonctions de rapport de la base prennent une fin
 * INCLUSE: convertir avec `inclusiveEnd` au seul moment de l'appel.
 */
export function dashboardRangeBounds(
  range: DashboardRange,
  timeZone: string,
  dayOffsetMs: number,
  now: Date = new Date(),
): DashboardRangeBounds {
  const dayStart = (daysAgo: number) => getServiceDayStart(timeZone, dayOffsetMs, daysAgo, now);
  // Fin ouverte = maintenant (la milliseconde qui suit est exclue).
  const openEnd = new Date(now.getTime() + 1);
  switch (range) {
    case 'yesterday':
      return { start: dayStart(1), endExclusive: dayStart(0) };
    case '7d':
      return { start: dayStart(6), endExclusive: openEnd };
    case '30d':
      return { start: dayStart(29), endExclusive: openEnd };
    case 'today':
    default:
      return { start: dayStart(0), endExclusive: openEnd };
  }
}

/** Fin inclusive (derniere milliseconde de la periode), pour les fonctions de rapport. */
export function inclusiveEnd(endExclusive: Date): Date {
  return new Date(endExclusive.getTime() - 1);
}
