import { isoToZonedDay, resolveTenantTimezone } from '@/lib/timezones';

/**
 * Jour `AAAAMMJJ` d'un fichier exporte, dans le fuseau du RESTAURANT
 * (useTimeZone), pas celui de l'appareil: a 23 h 30 UTC, le rapport d'un
 * restaurant tchadien porte deja la date du lendemain, comme son contenu.
 */
export function fileDay(timeZone?: string, now = new Date()): string {
  return isoToZonedDay(now.toISOString(), timeZone ?? resolveTenantTimezone({})).replaceAll(
    '-',
    '',
  );
}
