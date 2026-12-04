'use client';

import { useCallback, useRef } from 'react';
import { actionMarkQrReprinted } from '@/app/actions/qr-orders';
import { usePermissions } from '@/hooks/usePermissions';
import { logger } from '@/lib/logger';

interface QrReprintedCallbacks {
  /** Single-QR export: set only when the selected table QR is signed. */
  onSingle: (() => void) | undefined;
  /** Batch export: set only when at least one table QR is signed. */
  onBatch: (() => void) | undefined;
}

/**
 * D5: once the owner or the manager has downloaded or printed signed table QR
 * codes, the "reprint your QR codes" banner goes away for the whole restaurant
 * (server flag), not only on this device. Called at most once per page visit
 * (retried after a failure); other postes never call it (the database refuses
 * them anyway).
 */
export function useMarkQrReprinted(
  tenantId: string,
  selectedTableId: string | undefined,
  tableTokens: Record<string, string>,
): QrReprintedCallbacks {
  const { postes } = usePermissions();
  const done = useRef(false);
  const allowed = postes.includes('owner') || postes.includes('manager');

  const mark = useCallback(() => {
    if (!allowed || done.current) return;
    done.current = true;
    void actionMarkQrReprinted(tenantId).then((result) => {
      if (!result.success) {
        // Le bandeau reste affiche : on reessaiera au prochain export.
        done.current = false;
        logger.warn('Mark QR reprinted failed', { tenantId, error: result.error });
      }
    });
  }, [allowed, tenantId]);

  return {
    onSingle: selectedTableId && tableTokens[selectedTableId] ? mark : undefined,
    onBatch: Object.keys(tableTokens).length > 0 ? mark : undefined,
  };
}
