import type { OutboxEntry } from './outbox';
import { classifyStatus, readJson, siteReferrer } from './outbox-replay';

export const POS_ORDER_ENDPOINT = '/api/orders/pos';

/** Au plus long, l'attente d'un envoi demande a la main. */
const RESEND_TIMEOUT_MS = 20_000;

interface SaleBody {
  items?: unknown[];
  payment_method?: string;
  collected_minor?: number;
}

/**
 * Une vente de caisse se renvoie. Pas une vente payee dont la somme recue n'a
 * pas ete gardee (ancienne version) : le serveur inscrirait le prix du jour, pas
 * l'argent recu. Elle se ressaisit a la main, comme un paiement seul.
 */
export function canResend(entry: OutboxEntry): boolean {
  const body = (entry.body ?? {}) as SaleBody;
  return (
    entry.endpoint === POS_ORDER_ENDPOINT &&
    Array.isArray(body.items) &&
    (!body.payment_method || typeof body.collected_minor === 'number')
  );
}

export type ResendResult =
  | {
      kind: 'sent';
      /** Le serveur l'avait deja : rien n'a ete ajoute. */
      already: boolean;
      orderNumber?: string;
      /** Paiement envoye mais non inscrit : a encaisser depuis la liste. */
      unpaid: boolean;
      /** Reste a encaisser, unites mineures (les prix ont monte). */
      due?: number;
      /** Recu en trop, unites mineures (les prix ont baisse). */
      excess?: number;
    }
  | { kind: 'refused'; reason?: string; details?: string[] }
  /** Pas de reponse utilisable : la vente reste dans la liste, a reessayer. */
  | { kind: 'unreachable' };

/** Renvoie une vente, meme cle, meme restaurant : l'envoyer deux fois n'ajoute rien. */
export async function resendSale(
  entry: OutboxEntry,
  served: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<ResendResult> {
  let response: Response;
  try {
    response = await fetchImpl(entry.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(entry.body as object),
        deferred: { sold_at: entry.createdAt, served },
      }),
      ...siteReferrer(entry.siteSlug),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'unreachable' };
  }

  const body = await readJson(response);
  if (classifyStatus(response.status, entry.endpoint) === 'success') {
    // Une page de connexion ou un portail wifi repond 200 sans rien enregistrer.
    if (body.success !== true) return { kind: 'unreachable' };
    return {
      kind: 'sent',
      already: body.deduplicated === true,
      orderNumber: typeof body.orderNumber === 'string' ? body.orderNumber : undefined,
      unpaid: body.paid === false && typeof body.due !== 'number',
      due: typeof body.due === 'number' ? body.due : undefined,
      excess: typeof body.excess === 'number' ? body.excess : undefined,
    };
  }
  if (response.status >= 500 || response.status === 429 || response.status === 408) {
    return { kind: 'unreachable' };
  }
  return { kind: 'refused', reason: body.error, details: body.details };
}
