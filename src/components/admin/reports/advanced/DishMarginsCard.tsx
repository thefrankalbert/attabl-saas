'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useStockTranslations } from '@/hooks/useStockTranslations';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { ChartBarLineIcon } from '@hugeicons/core-free-icons';
import type { ColumnDef } from '@tanstack/react-table';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import { Badge } from '@/components/ui/badge';
import {
  computeDishMargin,
  computeMarginTotals,
  type DishMarginResult,
} from '@/lib/reports/advanced-report-math';
import type { DishMargin } from '@/hooks/queries/useAdvancedReports';
import type { CurrencyCode } from '@/types/admin.types';
import type { CurrencyFormatter } from '../reports.types';

interface DishMarginsCardProps {
  rows: DishMargin[];
  currency: CurrencyCode;
  fmt: CurrencyFormatter;
  /**
   * Faux : rapports de la carte. Par plat, la quantite vendue, le pourcentage
   * de cout matiere et le pourcentage de marge rendus par la base. AUCUN
   * montant en monnaie, aucun total.
   */
  withMoney?: boolean;
}

// `marginPct` de la ligne vient du calcul local quand les montants sont la,
// de la base (`DishMargin.marginPct`) sinon.
type Line = Omit<DishMargin, 'marginPct'> & DishMarginResult;

const pctLabel = (v: number | null) => (v === null ? '-' : `${v}%`);

function StatusBadge({ line }: { line: Line }) {
  const t = useTranslations('reports.advanced');
  if (line.hasRecipe && line.costComplete) return null;
  return (
    <Badge variant="outline" className="whitespace-nowrap text-xs">
      {t(line.hasRecipe ? 'costIncomplete' : 'noRecipe')}
    </Badge>
  );
}

/**
 * Marge par plat: ventes moins cout matiere (fiche technique x cout des
 * ingredients). Un plat sans fiche, ou dont un ingredient n'a pas de cout,
 * est signale tel quel: aucune marge n'est inventee.
 */
export function DishMarginsCard({ rows, currency, fmt, withMoney = true }: DishMarginsCardProps) {
  const t = useStockTranslations('reports.advanced');
  const terms = useSegmentTerms();
  const itemTerms = useItemTermParams();

  const lines = useMemo<Line[]>(
    () =>
      rows.map((r) =>
        withMoney
          ? { ...r, ...computeDishMargin(r, currency) }
          : { ...r, cost: null, margin: null, marginPct: r.marginPct },
      ),
    [rows, currency, withMoney],
  );
  const totals = useMemo(() => computeMarginTotals(rows, currency), [rows, currency]);

  const money = (v: number | null) => (v === null ? '-' : fmt(v));

  const columns = useMemo<ColumnDef<Line, unknown>[]>(() => {
    const all: ColumnDef<Line, unknown>[] = [
      {
        id: 'name',
        header: terms.item,
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{row.original.name}</span>
            <StatusBadge line={row.original} />
          </div>
        ),
      },
      {
        id: 'qty',
        header: () => <div className="text-right">{t('colSold')}</div>,
        cell: ({ row }) => <div className="text-right tabular-nums">{row.original.quantity}</div>,
      },
      {
        id: 'revenue',
        header: () => <div className="text-right">{t('colSales')}</div>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums whitespace-nowrap">
            {fmt(row.original.revenue)}
          </div>
        ),
      },
      {
        id: 'cost',
        header: () => <div className="text-right">{t('colCost')}</div>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums whitespace-nowrap">
            {row.original.cost === null ? '-' : fmt(row.original.cost)}
          </div>
        ),
      },
      {
        id: 'margin',
        header: () => <div className="text-right">{t('colMargin')}</div>,
        cell: ({ row }) => (
          <div className="text-right font-semibold tabular-nums whitespace-nowrap">
            {row.original.margin === null ? '-' : fmt(row.original.margin)}
          </div>
        ),
      },
      {
        id: 'foodCostPct',
        header: () => <div className="text-right">{t('colFoodCostPct')}</div>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums">{pctLabel(row.original.foodCostPct)}</div>
        ),
      },
      {
        id: 'marginPct',
        header: () => <div className="text-right">{t('colMarginPct')}</div>,
        cell: ({ row }) => (
          <div className="text-right tabular-nums">{pctLabel(row.original.marginPct)}</div>
        ),
      },
    ];
    // Avec les montants : le tableau d'avant (sans la colonne de cout en %).
    const hidden = withMoney ? ['foodCostPct'] : ['revenue', 'cost', 'margin'];
    return all.filter((c) => !hidden.includes(c.id as string));
  }, [t, terms.item, fmt, withMoney]);

  return (
    <SectionCard
      icon={ChartBarLineIcon}
      title={t('marginsTitle', itemTerms)}
      contentClassName="space-y-3"
      action={
        withMoney && rows.length > 0 ? (
          <p className="text-xs tabular-nums text-app-text-secondary">
            {t('marginsTotal', { margin: fmt(totals.margin), coverage: totals.coveragePct })}
          </p>
        ) : undefined
      }
    >
      <ResponsiveDataTable
        columns={columns}
        data={lines}
        emptyMessage={t('noSales')}
        cardsBelowXl
        mobileConfig={{
          renderCard: (l) => (
            <div className="rounded-xl border border-app-border/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-app-text">{l.name}</span>
                <StatusBadge line={l} />
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-app-text-secondary">
                <span>{t('colSold')}</span>
                <span className="text-right tabular-nums">{l.quantity}</span>
                {withMoney ? (
                  <>
                    <span>{t('colSales')}</span>
                    <span className="text-right tabular-nums">{fmt(l.revenue)}</span>
                    <span>{t('colCost')}</span>
                    <span className="text-right tabular-nums">{money(l.cost)}</span>
                    <span>{t('colMargin')}</span>
                    <span className="text-right font-semibold tabular-nums text-app-text">
                      {money(l.margin)}
                      {l.marginPct !== null && ` (${l.marginPct}%)`}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{t('colFoodCostPct')}</span>
                    <span className="text-right tabular-nums">{pctLabel(l.foodCostPct)}</span>
                    <span>{t('colMarginPct')}</span>
                    <span className="text-right font-semibold tabular-nums text-app-text">
                      {pctLabel(l.marginPct)}
                    </span>
                  </>
                )}
              </div>
            </div>
          ),
        }}
      />
      <p className="text-xs text-app-text-muted">
        {t(withMoney ? 'marginsHint' : 'marginsHintMenu', itemTerms)}
      </p>
    </SectionCard>
  );
}
