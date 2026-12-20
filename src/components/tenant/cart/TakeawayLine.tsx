'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useLayer } from '@/components/tenant/app-shell/app-shell-context';
import type { QRScanResult } from '@/components/tenant/QRScanner';
import { saveScannedTable } from '@/hooks/useScannedTable';

const QRScanner = dynamic(() => import('@/components/tenant/QRScanner'), {
  ssr: false,
  loading: () => null,
});

/** Sans table scannee la commande part a emporter (C-009): on le dit, et on offre de scanner. */
export function TakeawayLine({
  tenantSlug,
  tenantName,
}: {
  tenantSlug: string;
  tenantName: string;
}) {
  const t = useTranslations('tenant');
  const [isScanning, setIsScanning] = useState(false);
  const close = useCallback(() => setIsScanning(false), []);
  useLayer(isScanning, close);

  const onScan = (result: QRScanResult) => {
    if (result.tableNumber) saveScannedTable(tenantSlug, result.tableNumber, result.tableToken);
    close();
  };

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-divider)] py-1 pl-4 pr-2"
    >
      <span className="text-[14px] font-semibold text-[var(--color-ink)]">
        {t('takeawayLabel')}
      </span>
      <Button
        type="button"
        variant="ghost"
        className="min-h-11 text-[13px] text-[var(--brand-accent)]"
        onClick={() => setIsScanning(true)}
      >
        {t('atTableAction')}
      </Button>
      {isScanning && <QRScanner isOpen onClose={close} onScan={onScan} tenantName={tenantName} />}
    </div>
  );
}
