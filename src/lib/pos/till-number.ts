const DAY_MS = 24 * 60 * 60 * 1000;

const storageKey = (tenantId: string) => `pos_order_${tenantId}`;

/**
 * Debut de la journee de service qui contient `now`, a partir d'un debut connu
 * (celui d'hier si la caisse est restee ouverte toute la nuit).
 */
// ponytail: journees de 24 h, juste dans les pays servis (aucun changement d'heure).
export function currentDayStart(knownStart: number, now: number): number {
  return knownStart + Math.floor((now - knownStart) / DAY_MS) * DAY_MS;
}

type Stored = { at?: unknown; number?: unknown; dayStart?: unknown };

function readStored(tenantId: string): Stored {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey(tenantId)) ?? 'null');
    return (stored ?? {}) as Stored;
  } catch {
    return {};
  }
}

/** Dernier debut de journee lu en base, garde sur l'appareil pour le hors ligne. */
export function readStoredDayStart(tenantId: string): number | null {
  const { dayStart } = readStored(tenantId);
  return typeof dayStart === 'number' ? dayStart : null;
}

/**
 * Numero local de la caisse : il repart a 1 avec la journee de SERVICE du
 * restaurant, pas a minuit UTC (un bar ouvert jusqu'a 4 h repartait a 1 en
 * pleine soiree). Simple aide a l'ecran : le vrai numero vient du serveur.
 *
 * `dayStart` null : appareil neuf, journee encore jamais lue. Minuit UTC sert
 * alors de repli.
 */
export function readTillNumber(tenantId: string, dayStart: number | null, now: number): number {
  const { at, number } = readStored(tenantId);
  if (typeof at !== 'number' || typeof number !== 'number') return 1;
  return at >= currentDayStart(dayStart ?? 0, now) ? number : 1;
}

export function writeTillNumber(
  tenantId: string,
  number: number,
  dayStart: number | null,
  now: number,
): void {
  try {
    localStorage.setItem(storageKey(tenantId), JSON.stringify({ at: now, number, dayStart }));
  } catch {
    // Quota full / private mode: the local counter is only a display aid.
  }
}

/** Temps restant avant la prochaine journee de service, en millisecondes. */
export function msUntilNextDay(dayStart: number, now: number): number {
  return currentDayStart(dayStart, now) + DAY_MS - now;
}
