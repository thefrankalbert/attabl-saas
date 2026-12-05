import { z } from 'zod';

/** Statuts proposes en puces sur /orders, dans l'ordre d'affichage. */
export const ORDER_FILTER_STATUSES = ['pending', 'preparing', 'ready', 'delivered'] as const;
export type OrderFilterStatus = (typeof ORDER_FILTER_STATUSES)[number];

/** Raccourci "En cours": ce qui n'est ni servi ni annule. */
export const ACTIVE_STATUSES: readonly OrderFilterStatus[] = ['pending', 'preparing', 'ready'];

const statusSchema = z.enum(ORDER_FILTER_STATUSES);

/** Garde les statuts connus, sans doublon, dans l'ordre d'affichage. */
function normalize(values: readonly unknown[]): OrderFilterStatus[] {
  const wanted = new Set(
    values.flatMap((v) => {
      const r = statusSchema.safeParse(v);
      return r.success ? [r.data] : [];
    }),
  );
  return ORDER_FILTER_STATUSES.filter((s) => wanted.has(s));
}

/**
 * Lit `?status=` : `active` ou une liste `pending,preparing`. Entree utilisateur,
 * donc liste blanche (une valeur inconnue est ignoree). `null` = parametre absent
 * ou sans aucun statut valide: l'appelant garde alors son filtre actuel.
 */
export function parseStatusParam(raw: string | null | undefined): OrderFilterStatus[] | null {
  if (!raw) return null;
  const parts = raw.split(',').map((p) => p.trim());
  const statuses = parts.includes('active')
    ? normalize([...parts, ...ACTIVE_STATUSES])
    : normalize(parts);
  return statuses.length > 0 ? statuses : null;
}

/** Valeur d'adresse d'un filtre : `undefined` quand il est vide (parametre retire). */
export function serializeStatusParam(statuses: readonly OrderFilterStatus[]): string | undefined {
  if (statuses.length === 0) return undefined;
  return isActiveSelection(statuses) ? 'active' : statuses.join(',');
}

/** Le filtre vaut exactement le raccourci "En cours". */
export function isActiveSelection(statuses: readonly OrderFilterStatus[]): boolean {
  return (
    statuses.length === ACTIVE_STATUSES.length && ACTIVE_STATUSES.every((s) => statuses.includes(s))
  );
}

/**
 * Relit un filtre garde en session. L'ancienne cle contenait une chaine
 * (`'all'`, `'active'`): toute valeur qui n'est pas un tableau de statuts connus
 * est ramenee au filtre vide.
 */
export function sanitizeStoredStatuses(stored: unknown): OrderFilterStatus[] {
  return Array.isArray(stored) ? normalize(stored) : [];
}

/** Applique un filtre de statuts (vide = toutes les commandes). */
export function matchesStatuses(status: string, statuses: readonly OrderFilterStatus[]): boolean {
  return statuses.length === 0 || (statuses as readonly string[]).includes(status);
}

/**
 * Fusionne des changements dans les parametres d'adresse COURANTS (jamais
 * depuis un objet vide: filtre et pagination ecrivent chacun leur cle sans
 * effacer celle de l'autre). `undefined` retire la cle.
 */
export function mergeSearchParams(
  current: string | URLSearchParams,
  patch: Record<string, string | undefined>,
): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) params.delete(key);
    else params.set(key, value);
  }
  return params.toString();
}
