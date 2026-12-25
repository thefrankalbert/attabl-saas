'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { logger } from '@/lib/logger';
import { dueFor } from '@/services/payment.calc';
import type { Order, ItemStatus } from '@/types/admin.types';

/**
 * Solde restant d'une commande, en unites MINEURES: ce qui est du (total +
 * pourboire) moins ce qui est deja entre au registre, remboursements deduits.
 * Jamais negatif. Isole pour etre teste: c'est de l'argent reclame a un client.
 */
export function remainingDueMinor(
  order: { total?: number | null; tip_amount?: number | null },
  tenders: ReadonlyArray<{ amount: number; status: string }>,
): number {
  const net = tenders.reduce((somme, t) => {
    if (t.status === 'completed') return somme + Number(t.amount || 0);
    if (t.status === 'refunded') return somme - Number(t.amount || 0);
    return somme;
  }, 0);
  const due = dueFor({
    total: Number(order.total || 0),
    tip_amount: Number(order.tip_amount || 0),
    display_currency: null,
  });
  return Math.max(0, due - net);
}

/**
 * Loads the tenant's orders that still need to be settled at the cash desk:
 * payment_status 'pending' OR 'partial', and not cancelled (any fulfillment
 * state - a QR order served to a table is exactly what the cashier must be able
 * to bill). A partly paid check still has money to collect: filtering on
 * 'pending' alone made it vanish from the panel as soon as a deposit was
 * recorded (audit 2026-11-10, C-042). Partial orders carry `amount_due`, the
 * balance left according to the payments ledger. This is
 * the data behind the POS "A encaisser" panel (audit finding C2): before this,
 * the caisse could only create brand-new sales and never pull up an existing QR
 * order to bill it, forcing a duplicate order.
 *
 * Realtime: any change to the tenant's orders reloads the list so a freshly
 * placed QR order appears, and a just-settled order disappears, without a manual
 * refresh. RLS scopes the browser client to the caller's tenant.
 */
export type UnpaidOrder = Order & {
  /** Un remboursement a deja ete fait sur cette note. */
  has_refund?: boolean;
  house_account_id?: string | null;
};

/** Cap of the "A encaisser" list (the newest are kept; the oldest in `older` mode). */
export const UNPAID_LIMIT = 100;

export function usePosUnpaidOrders(tenantId: string) {
  const [supabase] = useState(() => createClient());
  const [unpaidOrders, setUnpaidOrders] = useState<UnpaidOrder[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed load used to show an empty list ("nothing to settle") with a 0
  // badge: the cashier must see it failed and be able to retry.
  const [loadFailed, setLoadFailed] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [older, setOlder] = useState(false);
  // La portee lue par `load`, a jour meme pour un appel parti avant la bascule.
  const olderRef = useRef(false);
  /** null = compte illisible. */
  const [olderCount, setOlderCount] = useState<number | null>(0);
  /** Notes recentes, pour la pastille : ne suit pas la bascule. */
  const [recentCount, setRecentCount] = useState(0);
  // Every realtime event reloads: an OLDER response arriving after a newer one
  // put a just-settled order back in the list. Only the latest load may write.
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const showingOlder = olderRef.current;
    try {
      // Cash-desk scope: orders from the last 7 days, capped at 100 (unbounded
      // history made the panel unusable). Older unpaid orders are counted, and
      // listed on their own when the cashier asks for them (`older`).
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const unpaid = supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('tenant_id', tenantId)
        .in('payment_status', ['pending', 'partial'])
        .neq('status', 'cancelled');
      const [{ data, error }, { count, error: countError }] = await Promise.all([
        (showingOlder
          ? // Une note sur ardoise se regle sur l'ardoise : elle n'est pas oubliee.
            unpaid.lt('created_at', since).is('house_account_id', null)
          : unpaid.gte('created_at', since)
        )
          // Newest first, so the cap hides the OLDEST, not the order the cashier
          // is looking for; shown oldest first below.
          .order('created_at', { ascending: showingOlder })
          .limit(UNPAID_LIMIT),
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .in('payment_status', ['pending', 'partial'])
          .neq('status', 'cancelled')
          .is('house_account_id', null)
          .lt('created_at', since),
      ]);

      if (error) throw error;
      if (countError) logger.error('POS older unpaid orders count failed', countError);

      // Solde des notes payees en partie: lu au registre, jamais devine.
      const partialIds = (data || [])
        .filter((row: { payment_status?: string | null }) => row.payment_status === 'partial')
        .map((row: { id: string }) => row.id);
      const tendersByOrder = new Map<string, Array<{ amount: number; status: string }>>();
      if (partialIds.length > 0) {
        const { data: tenders, error: tendersError } = await supabase
          .from('payments')
          .select('order_id, amount, status')
          .eq('tenant_id', tenantId)
          .in('order_id', partialIds);
        if (tendersError) throw tendersError;
        for (const t of tenders || []) {
          const liste = tendersByOrder.get(t.order_id as string) ?? [];
          liste.push({ amount: Number(t.amount || 0), status: String(t.status) });
          tendersByOrder.set(t.order_id as string, liste);
        }
      }

      // Un acompte rendu en partie, ou une note remboursee puis reencaissee en
      // partie, reste dans la liste avec son solde exact et la mention d'un
      // remboursement : elle s'ouvre sur sa fiche, seul ecran qui decide du reste.
      const mapped = (data || []).map(
        (row: Record<string, unknown> & { order_items?: Array<Record<string, unknown>> }) => ({
          ...row,
          // PaymentModal reads order.total_price (mapped from the DB `total` column).
          total_price: Number(row.total || 0),
          amount_due:
            row.payment_status === 'partial'
              ? remainingDueMinor(
                  row as { total?: number | null; tip_amount?: number | null },
                  tendersByOrder.get(row.id as string) ?? [],
                )
              : undefined,
          has_refund: (tendersByOrder.get(row.id as string) ?? []).some(
            (t) => t.status === 'refunded',
          ),
          items: (row.order_items || []).map((oi) => ({
            id: oi.id as string,
            name: (oi.item_name as string) || '',
            quantity: (oi.quantity as number) || 1,
            price: (oi.price_at_order as number) || 0,
            menu_item_id: oi.menu_item_id as string | undefined,
            notes: oi.notes as string | undefined,
            customer_notes: oi.customer_notes as string | undefined,
            item_status: (oi.item_status as ItemStatus) || 'pending',
            modifiers: oi.modifiers as Array<{ name: string; price: number }> | undefined,
          })),
        }),
      );

      if (seq !== loadSeq.current) return;
      const list = mapped as UnpaidOrder[];
      setUnpaidOrders(showingOlder ? list : list.reverse());
      if (!showingOlder) setRecentCount(list.length);
      setTruncated((data || []).length >= UNPAID_LIMIT);
      setOlderCount(countError ? null : (count ?? 0));
      setLoadFailed(false);
    } catch (loadError) {
      logger.error('POS unpaid orders loading error', loadError);
      if (seq === loadSeq.current) setLoadFailed(true);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [supabase, tenantId]);

  useEffect(() => {
    load();
  }, [load]);

  // Back online: the realtime channel may have missed events meanwhile.
  useEffect(() => {
    const reload = () => {
      void load();
    };
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, [load]);

  useRealtimeSubscription<Record<string, unknown>>({
    channelName: `pos_unpaid_${tenantId}`,
    table: 'orders',
    filter: `tenant_id=eq.${tenantId}`,
    onChange: () => {
      load();
    },
  });

  const showOlder = useCallback(
    (next: boolean) => {
      olderRef.current = next;
      setOlder(next);
      setLoading(true);
      void load();
    },
    [load],
  );

  return {
    unpaidOrders,
    loading,
    loadFailed,
    truncated,
    /** La liste montre les notes de plus de 7 jours au lieu des recentes. */
    older,
    olderCount,
    recentCount,
    showOlder,
    refresh: load,
  };
}
