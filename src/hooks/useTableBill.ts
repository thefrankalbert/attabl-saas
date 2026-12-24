'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { createOrderService } from '@/services/order.service';
import type { TableBill } from '@/services/order/table-bill';
import { queryTimeoutSignal } from '@/hooks/queries/query-timeout';
import { logger } from '@/lib/logger';

export interface TableBillState {
  status: 'loading' | 'error' | 'ready';
  bill: TableBill | null;
}

interface BillTable {
  id: string;
  table_number: string;
  display_name?: string | null;
}

/**
 * Addition ouverte de la table choisie. `refreshKey` change a chaque mouvement
 * de commande recu en direct. Pas de copie gardee sur l'appareil: un montant
 * perime se lirait comme juste. Un echec remplace l'ancien montant.
 */
export function useTableBill(
  tenantId: string,
  table: BillTable | null,
  refreshKey: unknown,
): TableBillState & { retry: () => void } {
  const [loaded, setLoaded] = useState<{ tableId: string; bill: TableBill | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const tableId = table?.id ?? null;
  const tableNumber = table?.table_number ?? '';
  const displayName = table?.display_name ?? null;

  useEffect(() => {
    if (!tableId) return;
    let cancelled = false;
    void (async () => {
      let bill: TableBill | null = null;
      try {
        bill = await createOrderService(createClient()).getTableBill(
          tenantId,
          { table_number: tableNumber, display_name: displayName },
          queryTimeoutSignal(),
        );
      } catch (error) {
        if (!cancelled) logger.error('Failed to load the table bill', error);
      }
      if (!cancelled) setLoaded({ tableId, bill });
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId, tableId, tableNumber, displayName, refreshKey, attempt]);

  // Panneau ferme puis rouvert: on relit, on ne montre jamais l'ancien montant.
  useEffect(() => () => setLoaded(null), [tableId]);

  // Retour du reseau: le direct a pu manquer des mouvements.
  useEffect(() => {
    const reload = () => setAttempt((n) => n + 1);
    window.addEventListener('online', reload);
    return () => window.removeEventListener('online', reload);
  }, []);

  const retry = useCallback(() => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  }, []);

  if (!loaded || loaded.tableId !== tableId) return { status: 'loading', bill: null, retry };
  return { status: loaded.bill ? 'ready' : 'error', bill: loaded.bill, retry };
}
