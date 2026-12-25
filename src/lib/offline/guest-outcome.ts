/**
 * Sort d'une commande convive passee par la file (browser-only).
 *
 * La preuve est POSITIVE : elle vient du journal de la file, ecrit par le drain
 * de la page ou du service worker. Une entree disparue ne prouve rien.
 *
 * Un seul lecteur du journal (useOrderOutbox 'guest') note le sort ici ; la page
 * de confirmation ne fait que le lire, meme apres un rechargement ou un bandeau
 * ferme.
 */

import { logger } from '@/lib/logger';
import type { Outbox, OutboxEntry } from './outbox';

const OUTCOMES_KEY = 'attabl_queued_outcomes';
/** Les plus anciens sortent : la liste ne grossit pas sans fin. */
const MAX_OUTCOMES = 10;

export interface GuestOutcome {
  /** client_request_id de la commande (id de l'entree en file). */
  ref: string;
  /** Present seulement quand le serveur a confirme la commande. */
  orderId?: string;
  awaitingValidation?: boolean;
  /** Motif du refus, ou 'expired'. */
  reason?: string;
}

function readOutcomes(): GuestOutcome[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OUTCOMES_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as GuestOutcome[]) : [];
  } catch {
    return [];
  }
}

export function readGuestOutcome(ref: string): GuestOutcome | undefined {
  return readOutcomes().find((outcome) => outcome.ref === ref);
}

function recordGuestOutcome(outcome: GuestOutcome): void {
  try {
    const others = readOutcomes().filter((o) => o.ref !== outcome.ref);
    localStorage.setItem(OUTCOMES_KEY, JSON.stringify([...others, outcome].slice(-MAX_OUTCOMES)));
  } catch (err) {
    logger.warn('Could not persist queued order outcome', { error: err });
  }
}

/** Ajoute la commande a "Mes commandes" du restaurant. Ne leve jamais. */
export function rememberOrderId(tenantSlug: string | null, orderId: string | undefined): void {
  try {
    const key = `attabl_${tenantSlug}_order_ids`;
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    const storedIds: string[] = Array.isArray(parsed) ? parsed : [];
    if (orderId && !storedIds.includes(orderId)) {
      localStorage.setItem(key, JSON.stringify([...storedIds, orderId]));
    }
  } catch (err) {
    logger.warn('Could not persist order id to localStorage', { error: err });
  }
}

/**
 * Note le sort des commandes du journal, retire les preuves d'arrivee et rend ce
 * qui reste a montrer dans le bandeau (les commandes perdues).
 */
export async function settleGuestOrders(
  outbox: Outbox,
  entries: OutboxEntry[],
  tenantSlug: string,
): Promise<OutboxEntry[]> {
  const lost: OutboxEntry[] = [];
  const arrivedIds: string[] = [];
  for (const entry of entries) {
    if (!entry.arrived) {
      recordGuestOutcome({ ref: entry.id, reason: entry.lastError });
      lost.push(entry);
      continue;
    }
    // Le journal est commun a tous les restaurants du domaine principal : l'entree
    // dit le sien. Sur un sous-domaine, le stockage est deja propre au restaurant.
    rememberOrderId(entry.siteSlug ?? tenantSlug, entry.arrived.orderId);
    recordGuestOutcome({ ref: entry.id, ...entry.arrived });
    arrivedIds.push(entry.id);
  }
  if (arrivedIds.length > 0) await outbox.clearRejected(arrivedIds);
  return lost;
}
