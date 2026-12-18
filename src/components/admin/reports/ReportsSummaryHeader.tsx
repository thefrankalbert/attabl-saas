'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CreditCardIcon,
  Dollar01Icon,
  Download01Icon,
  Loading03Icon,
  ShoppingBag01Icon,
  Csv01Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { ReportKpiCard } from './ReportKpiCard';
import { PeriodPills } from './PeriodPills';
import type { CurrencyFormatter, Period, ReportSummary } from './reports.types';

interface ReportsSummaryHeaderProps {
  fmt: CurrencyFormatter;
  period: Period;
  setPeriod: (p: Period) => void;
  summary: ReportSummary;
  revenueTrend: number | undefined;
  ordersTrend: number | undefined;
  basketTrend: number | undefined;
  exporting: boolean;
  exportingCsv: boolean;
  onExportCSV: () => void;
  onExportPDF: () => void;
  /** Faux : rapports de la carte, aucune tuile de chiffre (lot 2, decision 6). */
  withMoney?: boolean;
}

export function ReportsSummaryHeader({
  fmt,
  period,
  setPeriod,
  summary,
  revenueTrend,
  ordersTrend,
  basketTrend,
  exporting,
  exportingCsv,
  onExportCSV,
  onExportPDF,
  withMoney = true,
}: ReportsSummaryHeaderProps) {
  const t = useTranslations('reports');

  const kpis = [
    {
      key: 'revenue',
      Icon: Dollar01Icon,
      label: t('revenueLabel'),
      value: fmt(summary.revenue) as string | number,
      trend: revenueTrend,
      // Pourboires: une ligne a part. Ce n'est PAS une part du chiffre au-dessus:
      // le chiffre d'affaires suit la date de chaque versement au registre, les
      // pourboires la date ou la commande est soldee (paid_at). Le libelle le dit.
      note: t('tipsLine', { amount: fmt(summary.tips) }),
    },
    {
      key: 'orders',
      Icon: ShoppingBag01Icon,
      label: t('orders'),
      value: summary.orders as string | number,
      trend: ordersTrend,
      note: null,
    },
    {
      key: 'basket',
      Icon: CreditCardIcon,
      label: t('averageBasket'),
      value: fmt(summary.avgBasket) as string | number,
      trend: basketTrend,
      note: null,
    },
  ];

  return (
    <div className="shrink-0 space-y-4">
      <AdminPageHeader
        title={t('title')}
        actions={
          <>
            <PeriodPills period={period} setPeriod={setPeriod} />
            <div className="ml-auto flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={onExportCSV}
                disabled={exportingCsv}
              >
                {exportingCsv ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <HugeiconsIcon icon={Csv01Icon} size={16} strokeWidth={1.5} />
                )}
                CSV
              </Button>
              <Button
                variant="default"
                size="sm"
                className="shrink-0"
                onClick={onExportPDF}
                disabled={exporting}
              >
                {exporting ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <HugeiconsIcon icon={Download01Icon} size={16} strokeWidth={1.5} />
                )}
                PDF
              </Button>
            </div>
          </>
        }
      />

      {/* -- KPI Cards -- */}
      {withMoney && (
        <div data-testid="report-kpis" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {kpis.map(({ key, Icon, label, value, trend, note }) => (
            <ReportKpiCard
              key={key}
              icon={Icon}
              label={label}
              value={value}
              trend={trend}
              note={note}
            />
          ))}
        </div>
      )}
    </div>
  );
}
