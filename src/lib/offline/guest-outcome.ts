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
const MAX_OUTCOMES = 50;
/** Secours de cet onglet quand le stockage est plein ou bloque. */
const unsaved = new Map<string, GuestOutcome>();

export interface GuestOutcome {
  /** client_request_id de la commande (id de l'entree en file). */
  ref: string;
  /** Present seulement quand le serveur a confirme la commande. */
  orderId?: string;
  awaitingValidation?: boolean;
  /** Motif garde par la file: phrase du serveur, ou code ('expired', 'http_500'). */
  reason?: string;
}

/**
 * Le serveur a-t-il REFUSE ? Un refus porte une phrase. Un code ('expired',
 * 'http_500') dit seulement qu'on a cesse d'essayer: une reponse a pu se perdre
 * en route, la commande est peut-etre en cuisine.
 */
export function isServerRefusal(reason: string | undefined): boolean {
  return /\s/.test(reason ?? '');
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
  return unsaved.get(ref) ?? readOutcomes().find((outcome) => outcome.ref === ref);
}

/** Rend false si le sort n'a pas pu etre ecrit (il reste lisible dans cet onglet). */
function recordGuestOutcome(outcome: GuestOutcome): boolean {
  try {
    const others = readOutcomes().filter((o) => o.ref !== outcome.ref);
    localStorage.setItem(OUTCOMES_KEY, JSON.stringify([...others, outcome].slice(-MAX_OUTCOMES)));
    unsaved.delete(outcome.ref);
    return true;
  } catch (err) {
    unsaved.set(outcome.ref, outcome);
    logger.warn('Could not persist queued order outcome', { error: err });
    return false;
  }
}

/** Ajoute la commande a "Mes commandes" du restaurant. Ne leve jamais ; false si non ecrit. */
export function rememberOrderId(tenantSlug: string | null, orderId: string | undefined): boolean {
  try {
    const key = `attabl_${tenantSlug}_order_ids`;
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    const storedIds: string[] = Array.isArray(parsed) ? parsed : [];
    if (orderId && !storedIds.includes(orderId)) {
      localStorage.setItem(key, JSON.stringify([...storedIds, orderId]));
    }
    return true;
  } catch (err) {
    logger.warn('Could not persist order id to localStorage', { error: err });
    return false;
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
    const listed = rememberOrderId(entry.siteSlug ?? tenantSlug, entry.arrived.orderId);
    const recorded = recordGuestOutcome({ ref: entry.id, ...entry.arrived });
    // Rien n'est retire tant que tout n'est pas ecrit : on reessaiera.
    if (listed && recorded) arrivedIds.push(entry.id);
  }
  if (arrivedIds.length > 0) await outbox.clearRejected(arrivedIds);
  return lost;
}
