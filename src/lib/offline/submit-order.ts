/**
 * Order submission through the durable outbox (browser-only).
 *
 * submitOrder posts an order and, when the network is unreachable or the server
 * is transiently failing, queues it in IndexedDB to replay on reconnect. The
 * client_request_id makes every replay idempotent server-side (migration
 * 20260628010000), so a queued-then-sent order never duplicates.
 *
 * replayOrderEntry is the drain-side counterpart: it re-posts a queued entry and
 * classifies the response so the outbox knows whether to drop, retry, or give up.
 */

import { getOrderOutbox } from './outbox-idb';
import { getOutboxIdentity } from './outbox-identity';
import type { Outbox, OutboxDetail } from './outbox';
import {
  classifyStatus,
  isDefinitiveRefusal,
  readJson,
  replayOrderEntry,
  siteReferrer,
  RESTAURANT_UNKNOWN_CODE,
  OUTBOX_SYNC_TAG,
} from './outbox-replay';

// replayOrderEntry / OUTBOX_SYNC_TAG live in the DOM-free outbox-replay module so
// they can also run inside the service worker. replayOrderEntry is re-exported
// here to keep the existing import path (`@/lib/offline/submit-order`) stable.
export { replayOrderEntry };

/** Dispatched on window after an order is queued, so the outbox UI updates now. */
export const OUTBOX_CHANGED_EVENT = 'attabl:outbox-changed';

/** Longest wait for the order POST before it is queued for a later replay. */
const SUBMIT_TIMEOUT_MS = 15_000;

/**
 * Best-effort registration of a Background Sync so the service worker replays
 * the outbox when connectivity returns, even if no tab is open. Silently no-ops
 * where SyncManager is unavailable (Safari/iOS) - the page-side interval/online
 * drain in useOrderOutbox remains the fallback.
 */
async function registerOutboxSync(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  // Only when a SW already controls this page. `navigator.serviceWorker.ready`
  // NEVER resolves when no worker ever activates (dev mode, incognito, blocked
  // registration, pre-activation) - awaiting it there would hang forever. The
  // controller check short-circuits that case; the interval/online drain in
  // useOrderOutbox is the fallback.
  if (!navigator.serviceWorker.controller) return;
  try {
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    await reg.sync?.register(OUTBOX_SYNC_TAG);
  } catch {
    // Ignore: no Background Sync support, or registration blocked. The fallback
    // drain paths still flush the outbox.
  }
}

/** True for the abort raised by AbortSignal.timeout (TimeoutError, or AbortError on older engines). */
function isTimeoutError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ((error as { name: unknown }).name === 'TimeoutError' ||
      (error as { name: unknown }).name === 'AbortError')
  );
}

export type SubmitResult =
  | { status: 'sent'; data: unknown }
  // accepted into the durable outbox; will sync later. `unconfirmed` is true when
  // the request timed out: the server may ALREADY hold the order, so the UI must
  // not claim that it has not arrived.
  | { status: 'queued'; unconfirmed?: boolean }
  | { status: 'rejected'; error: string; details?: string[]; code?: string } // server refused
  | { status: 'failed'; error: string }; // could not send AND could not queue

/** Restaurant de la page courante sur le domaine principal, sinon undefined. */
function currentSiteSlug(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.pathname.match(/^\/sites\/([^/]+)/)?.[1];
}

export interface SubmitOrderArgs {
  endpoint: string;
  /** Body WITHOUT the key; client_request_id is injected here. */
  body: Record<string, unknown>;
  clientRequestId: string;
  /** Champs ajoutes au corps seulement s'il part en file (vente envoyee plus tard). */
  whenQueued?: Record<string, unknown>;
  /** Overridable for tests. */
  fetchImpl?: typeof fetch;
  outbox?: Outbox | null;
  now?: number;
  /**
   * Ressource visee (`table:<id>`, `order:<id>`). Garantit l'ordre de rejeu par
   * ressource au drain (OFF-08). A omettre quand l'ecriture est independante,
   * comme la creation d'une commande.
   */
  scopeKey?: string;
  /** Garde avec l'entree en file, pour l'afficher si l'envoi est refuse. */
  detail?: OutboxDetail;
}

export async function submitOrder({
  endpoint,
  body,
  clientRequestId,
  whenQueued,
  fetchImpl = fetch,
  outbox = getOrderOutbox(),
  now = Date.now(),
  scopeKey,
  detail,
}: SubmitOrderArgs): Promise<SubmitResult> {
  const fullBody = { ...body, client_request_id: clientRequestId };
  // Lus au moment du GESTE: l'echec arrive jusqu'a 30 s plus tard, et le
  // selecteur change de restaurant sans recharger la page. Lus apres, la vente
  // de A partait marquee B.
  const siteSlug = currentSiteSlug();
  const identity = getOutboxIdentity();

  const queue = async (reason: string, unconfirmed = false): Promise<SubmitResult> => {
    if (!outbox) {
      // No durable store (SSR / IndexedDB blocked): cannot guarantee the write,
      // so surface a failure rather than silently dropping the order.
      return { status: 'failed', error: reason };
    }
    // Marque l'entree avec la session qui l'a produite (OFF-07): au rejeu, le
    // drain refuse de la faire partir sous l'identite de quelqu'un d'autre.
    const entry = await outbox.enqueue({
      id: clientRequestId,
      endpoint,
      body: { ...fullBody, ...whenQueued },
      now,
      ownerUserId: identity?.userId,
      ownerTenantId: identity?.tenantId,
      siteSlug,
      scopeKey,
      detail,
    });
    if (!entry) {
      // File pleine (MAX_ENTRIES). On refuse franchement: laisser croire que la
      // commande est en securite alors qu'elle n'a pas ete stockee serait pire
      // que l'erreur affichee au caissier.
      return { status: 'failed', error: 'outbox-full' };
    }
    // Nudge any mounted outbox UI to refresh its count / attempt a drain.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
    }
    // Ask the service worker to replay the outbox via Background Sync when the
    // network returns - covers the case where the tab is closed during the
    // outage. Fire-and-forget: the order is already durably queued, so the
    // return must not wait on (or hang behind) SW readiness. Browsers without
    // SyncManager (e.g. Safari/iOS) fall back to the interval/online drain.
    void registerOutboxSync();
    return unconfirmed ? { status: 'queued', unconfirmed: true } : { status: 'queued' };
  };

  const post = () =>
    fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fullBody),
      ...siteReferrer(siteSlug),
      // A half-dead connection (captive portal, weak 2G) can leave fetch pending
      // forever: the till's submit lock never released and every next order was
      // swallowed in silence. After the timeout the order is queued; the
      // idempotency key makes the later replay safe even if the server did get it.
      signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
    });

  let response: Response;
  try {
    response = await post();
  } catch (firstError) {
    if (!isTimeoutError(firstError)) {
      // Offline / DNS / connection refused: durable-queue it.
      return queue('network');
    }
    // Timeout under load: the server may have created the order after we gave
    // up. Retry ONCE with the same idempotency key; if the order exists the
    // server returns it, so the customer gets a real confirmation.
    try {
      response = await post();
    } catch {
      return queue('timeout', true);
    }
  }

  // Geste fait en ligne sans restaurant identifiable: le dire tout de suite.
  // Mis en file, il attendrait pour rien avec un message de coupure.
  if (response.status === 409) {
    const conflict = await readJson(response);
    if (conflict.code !== RESTAURANT_UNKNOWN_CODE) return queue('http_409');
    return {
      status: 'rejected',
      error: conflict.error ?? 'Erreur 409',
      code: RESTAURANT_UNKNOWN_CODE,
    };
  }
  const verdict = classifyStatus(response.status, endpoint);
  if (verdict === 'success') {
    const data = await readJson(response);
    // Un portail wifi repond 200 avec sa propre page : rien n'est enregistre.
    if (data.success !== true) return queue('not_confirmed');
    return { status: 'sent', data };
  }
  if (verdict === 'permanent') {
    const errBody = await readJson(response);
    return {
      status: 'rejected',
      error: errBody.error ?? `Erreur ${response.status}`,
      details: errBody.details,
      code: typeof errBody.code === 'string' ? errBody.code : undefined,
    };
  }
  if (response.status === 401 || response.status === 403) {
    const refusal = await readJson(response);
    if (isDefinitiveRefusal(response.status, refusal)) {
      return {
        status: 'rejected',
        error: refusal.error ?? `Erreur ${response.status}`,
        code: typeof refusal.code === 'string' ? refusal.code : undefined,
      };
    }
  }
  // transient (5xx / 429 / 408, session 401/403): queue for replay
  return queue(`http_${response.status}`);
}
