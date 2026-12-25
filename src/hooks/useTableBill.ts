'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { createOrderService } from '@/services/order.service';
import type { TableBill } from '@/services/order/table-bill';
import { queryTimeoutSignal } from '@/hooks/queries/query-timeout';
import { logger } from '@/lib/logger';

/**
 * Le direct ne dit pas tout: une commande reprise par un collegue devient
 * invisible sans evenement. Le panneau ouvert se relit donc de lui-meme.
 */
export const BILL_REFRESH_MS = 30_000;

export interface TableBillState {
  status: 'loading' | 'error' | 'ready';
  bill: TableBill | null;
  /** Une relecture est en cours: le montant affiche n'est pas encore confirme. */
  refreshing: boolean;
}

interface BillTable {
  id: string;
  table_number: string;
  display_name?: string | null;
}

/**
 * Addition ouverte de la table choisie. `refreshKey` change a chaque mouvement
 * de commande recu en direct. Pas de copie gardee sur l'appareil: un montant
 * perime se lirait comme juste. Un echec, une coupure ou une mise en veille
 * efface le montant.
 */
export function useTableBill(
  tenantId: string,
  table: BillTable | null,
  refreshKey: number,
): TableBillState & { retry: () => void } {
  const [loaded, setLoaded] = useState<{
    tableId: string;
    seq: number;
    request: string;
    bill: TableBill | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const opening = useRef<object | null>(null);
  const lastSeq = useRef(0);
  const tableId = table?.id ?? null;
  const tableNumber = table?.table_number ?? '';
  const displayName = table?.display_name ?? null;
  const request = `${refreshKey}:${attempt}`;

  // Une ouverture du panneau: ses reponses tardives ne servent plus ensuite, et
  // un panneau rouvert relit au lieu de montrer l'ancien montant.
  useEffect(() => {
    if (!tableId) return;
    opening.current = {};
    const reload = () => setAttempt((n) => n + 1);
    // Nouveau jeton: une reponse deja en route ne remet pas l'ancien montant.
    const cut = () => {
      opening.current = {};
      setLoaded({ tableId, seq: lastSeq.current, request: '', bill: null });
    };
    // Telephone verrouille: efface en partant, relu au reveil.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') return reload();
      opening.current = {};
      setLoaded(null);
    };
    window.addEventListener('online', reload);
    window.addEventListener('offline', cut);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(reload, BILL_REFRESH_MS);
    return () => {
      opening.current = null;
      window.removeEventListener('online', reload);
      window.removeEventListener('offline', cut);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
      setLoaded(null);
    };
  }, [tableId]);

  useEffect(() => {
    if (!tableId) return;
    const mine = opening.current;
    const seq = ++lastSeq.current;
    void (async () => {
      let bill: TableBill | null = null;
      try {
        bill = await createOrderService(createClient()).getTableBill(
          tenantId,
          { table_number: tableNumber, display_name: displayName },
          queryTimeoutSignal(),
        );
      } catch (error) {
        if (opening.current === mine) logger.error('Failed to load the table bill', error);
      }
      if (opening.current !== mine) return;
      // Dans l'ordre des demandes: une reponse plus ancienne n'ecrase pas une
      // plus recente, mais une rafale de mouvements n'empeche pas d'afficher.
      setLoaded((prev) => (prev && prev.seq > seq ? prev : { tableId, seq, request, bill }));
    })();
  }, [tenantId, tableId, tableNumber, displayName, request]);

  const retry = useCallback(() => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  }, []);

  if (!loaded || loaded.tableId !== tableId)
    return { status: 'loading', bill: null, refreshing: false, retry };
  return {
    status: loaded.bill ? 'ready' : 'error',
    bill: loaded.bill,
    refreshing: loaded.request !== request,
    retry,
  };
}
