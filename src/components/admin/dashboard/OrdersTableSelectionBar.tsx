'use client';

import { useTranslations } from 'next-intl';
import { CancelCircleIcon, PrinterIcon, RefreshIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { ExportFormatButtons } from '@/components/admin/shared/ExportFormatButtons';
import { usePermissions } from '@/hooks/usePermissions';

interface OrdersTableSelectionBarProps {
  count: number;
  canChangeStatus: boolean;
  /** Au moins une commande choisie peut avancer avec les droits du membre. */
  canAdvance: boolean;
  onBulkAdvance: () => void;
  onBulkCancel: () => void;
  exportingPdf: boolean;
  onExportPdf: () => void;
  onExportCsv: () => void;
}

export function OrdersTableSelectionBar({
  count,
  canChangeStatus,
  canAdvance,
  onBulkAdvance,
  onBulkCancel,
  exportingPdf,
  onExportPdf,
  onExportCsv,
}: OrdersTableSelectionBarProps) {
  const t = useTranslations('admin');
  // Lot 3 : l'annulation groupee reste au droit "Annuler" EN ENTIER. Le niveau
  // borne annule une commande a la fois, depuis sa fiche, avec le code d'un
  // responsable (une autorisation vaut pour UNE commande).
  const canCancel = usePermissions().can('orders.cancel');

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[0.625rem] border border-[var(--ring)] bg-[var(--accent)] px-3 py-[7px]">
      <span className="text-[13px] font-semibold text-[var(--foreground)]">
        {t('selectedCount', { count })}
      </span>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          onClick={() => window.print()}
          className="h-[30px] gap-1.5 px-2.5 text-[13px] font-normal"
        >
          <HugeiconsIcon
            icon={PrinterIcon}
            size={14}
            strokeWidth={1.5}
            className="text-[var(--muted-foreground)]"
          />
          {t('bulkPrint')}
        </Button>
        {canChangeStatus && (
          <>
            {canAdvance && (
              <Button
                type="button"
                variant="outline"
                onClick={onBulkAdvance}
                className="h-[30px] gap-1.5 px-2.5 text-[13px] font-normal"
              >
                <HugeiconsIcon
                  icon={RefreshIcon}
                  size={14}
                  strokeWidth={1.5}
                  className="text-[var(--muted-foreground)]"
                />
                {t('bulkStatus')}
              </Button>
            )}
            {canCancel && (
              <Button
                type="button"
                variant="outline"
                onClick={onBulkCancel}
                className="h-[30px] gap-1.5 px-2.5 text-[13px] font-normal text-[var(--destructive)]"
              >
                <HugeiconsIcon icon={CancelCircleIcon} size={14} strokeWidth={1.5} />
                {t('bulkCancel')}
              </Button>
            )}
          </>
        )}
        <ExportFormatButtons
          onExport={(f) => (f === 'pdf' ? onExportPdf() : onExportCsv())}
          busy={exportingPdf ? 'pdf' : null}
          label={t('bulkExport')}
          buttonClassName="h-[30px] gap-1.5 px-2.5 text-[13px] font-normal"
          className="gap-1.5"
        />
      </div>
    </div>
  );
}
