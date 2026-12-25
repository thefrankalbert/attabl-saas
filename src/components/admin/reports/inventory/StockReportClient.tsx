'use client';

import { useMemo, useState } from 'react';
import { fileDay } from '@/lib/file-day';
import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { PrinterIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { logger } from '@/lib/logger';
import { buildTablePdf, type ExportFormat } from '@/lib/pdf/table-pdf';
import { ExportFormatButtons } from '@/components/admin/shared/ExportFormatButtons';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InventoryReportSheet, type ReportTenant } from './InventoryReportSheet';
import {
  buildStockReport,
  reportToCsv,
  type StockReportModel,
} from '@/lib/reports/inventory-report';
import type { StockStatus } from '@/types/inventory.types';
import type { CurrencyCode } from '@/types/admin.types';

interface StockReportClientProps {
  tenant: ReportTenant;
  stock: StockStatus[];
  currency: CurrencyCode;
  generatedAt: string; // ISO date string, formatted by the server for stable SSR
}

const MODELS: StockReportModel[] = ['simple', 'detailed', 'count-sheet'];
type Orientation = 'portrait' | 'landscape';

export function StockReportClient({
  tenant,
  stock,
  currency,
  generatedAt,
}: StockReportClientProps) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const tPdf = useTranslations('pdfExport');
  const { toast } = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [model, setModel] = useState<StockReportModel>('detailed');
  const [orientation, setOrientation] = useState<Orientation>('portrait');

  const labels = useMemo(
    () => ({
      ingredient: t('colIngredient'),
      unit: t('colUnit'),
      stock: t('colStock'),
      minAlert: t('colMinAlert'),
      theoretical: t('colTheoretical'),
      counted: t('colCounted'),
      gap: t('colGap'),
      category: t('colCategory'),
      unitCost: t('colUnitCost'),
      value: t('colValue'),
      status: t('colStatus'),
      low: t('statusLow'),
      ok: t('statusOk'),
      total: t('total'),
    }),
    [t],
  );

  const table = useMemo(
    () => buildStockReport(stock, model, currency, labels, locale),
    [stock, model, currency, labels, locale],
  );

  // Cartes telephone: la ligne de total n'a pas de nom, son libelle devient le titre.
  const cards = [
    ...table.rows,
    ...(table.totals
      ? [table.totals.map((v, i) => (i === 0 ? labels.total : v === labels.total ? '' : v))]
      : []),
  ];

  const subtitle = t('stockGeneratedOn', { date: generatedAt, count: stock.length });

  function downloadCsv() {
    const blob = new Blob(
      [`\uFEFF${reportToCsv(buildStockReport(stock, model, currency, labels))}`],
      { type: 'text/csv;charset=utf-8;' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stock-${model}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadPdf() {
    setBusy('pdf');
    try {
      const doc = await buildTablePdf({
        title: model === 'count-sheet' ? t('model_count-sheet') : t('stockReportTitle'),
        footer: tPdf('footer'),
        signature:
          model === 'count-sheet'
            ? [tPdf('countedBy'), tPdf('date'), tPdf('signature')]
            : undefined,
        emphasize: (col, text) =>
          col === table.columns.findIndex((c) => c.key === 'status') && text === labels.low,
        restaurantName: tenant.name,
        meta: [subtitle],
        columns: table.columns,
        rows: table.rows,
        totals: table.totals,
        orientation,
      });
      doc.save(`stock-${model}-${fileDay(timeZone)}.pdf`);
      toast({ title: t('pdfDownloaded') });
    } catch (err: unknown) {
      logger.error('Failed to export stock PDF', err);
      toast({ title: t('exportPdfError'), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  }

  const exportAs = (f: ExportFormat) => (f === 'pdf' ? void downloadPdf() : downloadCsv());

  return (
    <div className="flex flex-col gap-6 py-6">
      {/* Controls */}
      <div className="flex flex-wrap items-end gap-4 px-1 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="stock-report-model" className="text-xs text-app-text-secondary">
            {t('reportModel')}
          </Label>
          <Select value={model} onValueChange={(v) => setModel(v as StockReportModel)}>
            <SelectTrigger id="stock-report-model" className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODELS.map((m) => (
                <SelectItem key={m} value={m}>
                  {t(`model_${m}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="stock-report-orientation" className="text-xs text-app-text-secondary">
            {t('orientation')}
          </Label>
          <Select value={orientation} onValueChange={(v) => setOrientation(v as Orientation)}>
            <SelectTrigger id="stock-report-orientation" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="portrait">{t('portrait')}</SelectItem>
              <SelectItem value="landscape">{t('landscape')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()} className="gap-2">
            <HugeiconsIcon icon={PrinterIcon} size={16} strokeWidth={1.5} />
            {t('print')}
          </Button>
          <ExportFormatButtons
            onExport={exportAs}
            busy={busy}
            label={t('stockReportTitle')}
            size="default"
          />
        </div>
      </div>

      {/* Telephone: la feuille A4 reduite est illisible, on montre les lignes en
          cartes. La feuille reste celle qui s'imprime. */}
      <div data-testid="report-cards" className="space-y-3 md:hidden print:hidden">
        {cards.map((row, ri) => (
          <Card key={ri} className="p-4">
            <p className="font-medium text-app-text break-words">{row[0]}</p>
            <dl className="mt-2 space-y-1 text-sm">
              {table.columns.slice(1).map((c, ci) =>
                row[ci + 1] ? (
                  <div key={c.key} className="flex justify-between gap-3">
                    <dt className="text-app-text-secondary">{c.label}</dt>
                    <dd className="text-right tabular-nums text-app-text">{row[ci + 1]}</dd>
                  </div>
                ) : null,
              )}
            </dl>
          </Card>
        ))}
        {table.rows.length === 0 && (
          <p className="text-center text-sm text-app-text-muted">{subtitle}</p>
        )}
      </div>

      {/* Sheet preview */}
      <div
        tabIndex={0}
        role="region"
        aria-label={t('stockReportTitle')}
        className="hidden overflow-x-auto rounded-xl border border-app-border bg-app-elevated p-4 md:block print:block print:overflow-visible print:border-0 print:bg-transparent print:p-0"
      >
        <InventoryReportSheet
          tenant={tenant}
          title={t('stockReportTitle')}
          subtitle={subtitle}
          table={table}
          orientation={orientation}
        />
      </div>

      {/* Print isolation: only #report-sheet prints, fitted to the A4 page */}
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #report-sheet, #report-sheet * { visibility: visible !important; }
          #report-sheet {
            position: absolute; left: 0; top: 0;
            width: 100% !important; max-width: none !important;
          }
          /* @page margin is the only page margin - drop the on-screen padding */
          #report-sheet .report-body { padding: 0 !important; }
          /* Fit the printable width with an AUTO layout: numbers stay on one
             line (nowrap) and the text columns wrap. table-layout: fixed cut
             amounts in the middle ("450 / 0 / FCFA"). The Table's own on-screen
             scroll wrapper (overflow-auto) must not clip the printed page. */
          #report-sheet table { table-layout: auto; width: 100%; }
          #report-sheet .overflow-auto { overflow: visible !important; }
          /* On paper the numbers may drop "FCFA" to the next line (a normal
             space) but never break inside the digits (narrow no-break spaces),
             so the 8 columns of the detailed model fit an A4 portrait page. */
          #report-sheet th, #report-sheet td {
            white-space: normal !important; overflow-wrap: normal !important;
            word-break: normal !important; font-size: 9.5px !important;
            padding: 5px 4px !important;
          }
          /* Repeat the table header on every printed page, keep rows whole */
          #report-sheet thead { display: table-header-group; }
          #report-sheet tfoot { display: table-footer-group; }
          #report-sheet tr,
          #report-sheet img { break-inside: avoid; }
          @page { size: A4 ${orientation}; margin: 14mm; }
        }
      `}</style>
    </div>
  );
}
