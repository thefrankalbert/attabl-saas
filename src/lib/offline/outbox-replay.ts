/**
 * Drain-side replay of queued order entries - isomorphic and DOM-free.
 *
 * This module deliberately references NO window/DOM globals (only fetch +
 * Response), so it can be bundled into the service worker (src/app/sw.ts) for
 * Background Sync as well as run on the page. Keeping it separate from
 * submit-order.ts (which touches `window`) is what lets the SW type-check under
 * the WebWorker lib without pulling in DOM types.
 */

import type { ReplayOutcome, SaleNotice } from './outbox';

/** Background Sync tag the SW listens on to drain the outbox on reconnect. */
export const OUTBOX_SYNC_TAG = 'attabl-outbox';

/** Route de vente de la caisse. */
export const POS_ORDER_ENDPOINT = '/api/orders/pos';

/** Route de commande du convive, sans session. */
const GUEST_ORDER_ENDPOINT = '/api/orders';

/** HTTP status -> what the outbox should do with the entry. */
export function classifyStatus(
  status: number,
  endpoint?: string,
): 'success' | 'permanent' | 'retry' {
  if (status >= 200 && status < 300) return 'success';
  // La commande CONVIVE (/api/orders) n'a pas de session a rafraichir: un 401
  // ou un 403 y est un refus metier (restaurant coupe, option hors forfait,
  // origine refusee). Le garder en file affichait "Commande enregistree" au
  // client alors que la cuisine ne la recevrait jamais (audit du 2026-11-14).
  if (endpoint === GUEST_ORDER_ENDPOINT && (status === 401 || status === 403)) {
    return 'permanent';
  }
  // Auth failures are transient for a queued order: an offline tablet's session
  // can expire mid-outage, then recover (refresh / re-login). Dropping a real
  // paid order on a 401/403 would lose it - keep and retry instead.
  if (status === 401 || status === 403) return 'retry';
  // Timeout, conflict, payload-too-large (often an edge/proxy limit), and rate
  // limit are transient: keep and retry later. 409 is what
  // /api/orders/mutations answers while a concurrent replay of the SAME
  // client_request_id is still in flight - the next drain resolves it.
  if (status === 408 || status === 409 || status === 413 || status === 429) return 'retry';
  // Server-side failure: transient, retry.
  if (status >= 500) return 'retry';
  // Other 4xx = business rejection (validation, price, coupon, conflict): the
  // same body will be rejected again, so do not keep replaying it.
  return 'permanent';
}

export interface OrderResponseBody {
  error?: string;
  details?: string[];
  /** Refus metier marque par /api/orders/pos (voir isDefinitiveRefusal). */
  definitif?: boolean;
  code?: string;
}

/**
 * Le serveur n'a pas pu dire de quel restaurant vient le geste. Il a REFUSE au
 * lieu de deviner: rien n'est ecrit, et une page du restaurant peut encore
 * l'envoyer. L'entree reste en file sans user ses tentatives (elle expire
 * comme les autres, et remonte alors a l'operateur).
 */
export const RESTAURANT_UNKNOWN_CODE = 'restaurant_inconnu';

/**
 * M2 (audit fonctionnel 2026-12-18): sur /api/orders/pos, un 401/403 reste "a
 * reessayer" (session expiree pendant une coupure, recuperable). Mais un refus
 * METIER (restaurant gele, essai fini, option hors offre, poste sans droit)
 * echouera pareil a chaque envoi: le mettre en file affichait "en attente
 * d'envoi" comme une coupure reseau, le caissier rendait la monnaie, puis la
 * vente disparaissait. Le serveur marque ces refus `definitif: true`; sans la
 * marque (session, ancien serveur, proxy), on garde le comportement prudent.
 */
export function isDefinitiveRefusal(status: number, body: OrderResponseBody): boolean {
  return (status === 401 || status === 403) && body.definitif === true;
}

export async function readJson(
  response: Response,
): Promise<OrderResponseBody & Record<string, unknown>> {
  try {
    return (await response.json()) as OrderResponseBody & Record<string, unknown>;
  } catch {
    return {};
  }
}

const positive = (value: unknown) => (typeof value === 'number' && value > 0 ? value : undefined);

/** Ce que le caissier doit savoir d'une vente acceptee ; undefined quand tout est regle. */
export function saleNotice(body: Record<string, unknown>): SaleNotice | undefined {
  const due = positive(body.due);
  const excess = positive(body.excess);
  const overbooked = positive(body.overbooked);
  const unpaid = body.paid === false && !due;
  const recordedMethod = typeof body.recordedMethod === 'string' ? body.recordedMethod : undefined;
  if (!due && !excess && !overbooked && !unpaid && !recordedMethod) return undefined;
  return {
    due,
    excess,
    overbooked,
    unpaid: unpaid || undefined,
    recordedMethod,
    orderNumber: typeof body.orderNumber === 'string' ? body.orderNumber : undefined,
  };
}

/**
 * Dit au serveur quel restaurant est vise. Le service worker n'a pas de page
 * d'origine, et la page a pu changer de restaurant depuis le geste. Meme
 * indice que celui d'une page ouverte, verifie de la meme facon.
 */
export function siteReferrer(siteSlug: string | undefined): { referrer?: string } {
  return siteSlug ? { referrer: `/sites/${siteSlug}/` } : {};
}

/** Longest wait for one replayed POST (kept local: this module runs in the SW too). */
const REPLAY_TIMEOUT_MS = 15_000;

/** Drain-side replay of one queued order entry. */
export async function replayOrderEntry(
  entry: { endpoint: string; body: unknown; siteSlug?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ReplayOutcome> {
  let response: Response;
  try {
    response = await fetchImpl(entry.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry.body),
      ...siteReferrer(entry.siteSlug),
      // Same bound as the first send: a hung request must not block the drain.
      signal: AbortSignal.timeout(REPLAY_TIMEOUT_MS),
    });
  } catch (err) {
    // Could not reach the server at all (offline / captive portal / DNS). This
    // is NOT the order's fault, so it must not count toward the attempt budget -
    // otherwise a long outage would drop the very orders the outbox exists to
    // protect.
    return {
      kind: 'retry',
      reason: err instanceof Error ? err.message : 'network',
      countsAsAttempt: false,
    };
  }

  const verdict = classifyStatus(response.status, entry.endpoint);
  if (verdict === 'success') {
    const body = await readJson(response);
    // Un portail wifi repond 200 avec sa propre page : rien n'est enregistre, l'entree reste.
    if (body.success !== true) {
      return { kind: 'retry', reason: 'not_confirmed', countsAsAttempt: false };
    }
    if (entry.endpoint === GUEST_ORDER_ENDPOINT && typeof body.orderId === 'string') {
      const awaitingValidation = body.awaitingValidation === true || undefined;
      return { kind: 'success', arrived: { orderId: body.orderId, awaitingValidation } };
    }
    if (entry.endpoint !== POS_ORDER_ENDPOINT) return { kind: 'success' };
    return { kind: 'success', notice: saleNotice(body) };
  }
  if (verdict === 'retry' && (response.status === 401 || response.status === 403)) {
    const refusal = await readJson(response);
    if (isDefinitiveRefusal(response.status, refusal)) {
      return { kind: 'permanent', reason: refusal.error ?? `http_${response.status}` };
    }
  }
  if (response.status === 409 && (await readJson(response)).code === RESTAURANT_UNKNOWN_CODE) {
    return { kind: 'retry', reason: RESTAURANT_UNKNOWN_CODE, countsAsAttempt: false };
  }
  if (verdict === 'retry') {
    // 429 and 503 are the server saying "later": a 3-minute outage used to take
    // paid sales out of the queue. They wait, bounded by the entry's max age.
    // The other server-answered transient statuses (401/403/408/413/5xx) count
    // toward the bounded attempt budget. This is deliberate for 401/403 too:
    // on reconnect Supabase refreshes the session BEFORE the outbox drains, so a
    // replay almost never sees 401; when it does, it means the refresh failed or
    // the request is genuinely forbidden - both must eventually give up and
    // surface (permanentlyFailed) instead of becoming an immortal entry that is
    // re-POSTed forever. MAX_ATTEMPTS is generous enough (drains spread over
    // mount/online/refocus/15s-interval) that a recoverable session survives.
    const later = response.status === 429 || response.status === 503;
    return { kind: 'retry', reason: `http_${response.status}`, countsAsAttempt: !later };
  }
  const errBody = await readJson(response);
  const reason = errBody.error ?? `http_${response.status}`;
  // Convive : nommer ce qui ne passe plus (l'article retire), pas seulement le dire.
  const named =
    entry.endpoint === GUEST_ORDER_ENDPOINT && errBody.error && Array.isArray(errBody.details)
      ? errBody.details
          .filter((detail) => typeof detail === 'string')
          .slice(0, 3)
          .join(', ')
      : '';
  return { kind: 'permanent', reason: named ? `${reason} : ${named}` : reason };
}
