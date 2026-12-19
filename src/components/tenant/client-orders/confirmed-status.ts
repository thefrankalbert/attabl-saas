import type { createClient } from '@/lib/supabase/client';
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from './types';

/**
 * Audit securite du 2026-12-13 (L1-B7): le canal Realtime `order:<id>` est
 * public. Quiconque connait l'identifiant d'une commande peut y emettre un
 * evenement `status` avec la cle publique, et faire afficher au convive un faux
 * statut ou une fausse alerte "prete".
 *
 * Un evenement recu ne sert donc plus que de SIGNAL : il est filtre (bonne
 * commande, statut connu), puis le statut affiche est relu dans la base par
 * `get_orders_for_tracking`. Seul ce statut relu est montre, et seul lui
 * declenche l'alerte "prete".
 */

export const KNOWN_ORDER_STATUSES: ReadonlySet<string> = new Set([
  ...ACTIVE_STATUSES,
  ...TERMINAL_STATUSES,
]);

/**
 * Rend l'identifiant de la commande si l'evenement la concerne et porte un
 * statut connu, sinon `null` (evenement ignore).
 */
export function readStatusBroadcast(payload: unknown, expectedOrderId: string): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const { id, status } = payload as { id?: unknown; status?: unknown };
  if (id !== expectedOrderId) return null;
  if (typeof status !== 'string' || !KNOWN_ORDER_STATUSES.has(status)) return null;
  return expectedOrderId;
}

type BrowserClient = Pick<ReturnType<typeof createClient>, 'rpc'>;

/** Statut de la commande tel que la base le rend, ou `null` si illisible. */
export async function fetchConfirmedStatus(
  supabase: BrowserClient,
  tenantId: string,
  orderId: string,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_orders_for_tracking', {
    p_tenant_id: tenantId,
    p_order_ids: [orderId],
  });
  if (error) return null;
  const rows = (data as unknown as Array<{ id?: string; status?: string }> | null) ?? [];
  const status = rows.find((r) => r.id === orderId)?.status;
  return typeof status === 'string' && KNOWN_ORDER_STATUSES.has(status) ? status : null;
}

/**
 * Relit le statut a chaque signal, une seule lecture a la fois par commande :
 * une rafale d'evenements donne au plus une lecture en cours plus une lecture
 * de rattrapage. Apres `cancel()`, plus aucun resultat n'est rendu.
 */
export function createStatusConfirmer(
  fetchStatus: (orderId: string) => Promise<string | null>,
  onConfirmed: (orderId: string, status: string) => void,
) {
  const inFlight = new Set<string>();
  const again = new Set<string>();
  let cancelled = false;

  const run = (orderId: string) => {
    inFlight.add(orderId);
    fetchStatus(orderId)
      .catch(() => null)
      .then((status) => {
        inFlight.delete(orderId);
        if (cancelled) return;
        if (status) onConfirmed(orderId, status);
        if (again.delete(orderId)) run(orderId);
      });
  };

  return {
    request(orderId: string) {
      if (cancelled) return;
      if (inFlight.has(orderId)) {
        again.add(orderId);
        return;
      }
      run(orderId);
    },
    cancel() {
      cancelled = true;
      again.clear();
    },
  };
}
