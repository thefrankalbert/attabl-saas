'use client';

import { useState, useCallback, useMemo, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { Chart03Icon } from '@hugeicons/core-free-icons';
import { ReportsSkeleton } from '@/components/admin/reports/ReportsSkeleton';
import { useReportData } from '@/hooks/queries';
import { useSessionState } from '@/hooks/useSessionState';
import { usePermissions } from '@/hooks/usePermissions';
import { ReportLoadError } from '@/components/admin/reports/ReportLoadError';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { formatCurrencyMinor } from '@/lib/utils/money';
import type { CurrencyCode } from '@/types/admin.types';

import type { Period } from '@/components/admin/reports/reports.types';
import { useReportExports } from '@/components/admin/reports/useReportExports';
import { ReportsSummaryHeader } from '@/components/admin/reports/ReportsSummaryHeader';
import { TopProductsCard } from '@/components/admin/reports/TopProductsCard';
import { ProductRankingTable } from '@/components/admin/reports/ProductRankingTable';
import { Skeleton } from '@/components/ui/skeleton';

// recharts-backed cards - lazy-load so recharts stays out of the reports route bundle.
const CHART_CARD_FALLBACK = (
  <Skeleton className="h-[320px] w-full rounded-xl border border-app-border" />
);
const RevenueChartCard = dynamic(
  () => import('@/components/admin/reports/RevenueChartCard').then((m) => m.RevenueChartCard),
  { ssr: false, loading: () => CHART_CARD_FALLBACK },
);
const CategoryBreakdownCard = dynamic(
  () =>
    import('@/components/admin/reports/CategoryBreakdownCard').then((m) => m.CategoryBreakdownCard),
  { ssr: false, loading: () => CHART_CARD_FALLBACK },
);
const ServerPerformanceCard = dynamic(
  () =>
    import('@/components/admin/reports/ServerPerformanceCard').then((m) => m.ServerPerformanceCard),
  { ssr: false, loading: () => CHART_CARD_FALLBACK },
);

// --- Types ----------------------------------------------

interface ReportsClientProps {
  tenantId: string;
  currency?: CurrencyCode;
  /** Fuseau du restaurant (resolveTenantTimezone): bornes des periodes. */
  timezone: string;
}

// --- Component ------------------------------------------

export default function ReportsClient({
  tenantId,
  currency = 'XAF',
  timezone,
}: ReportsClientProps) {
  const t = useTranslations('reports');
  // All report amounts (revenue, avg basket, avg order, daily/category/server
  // revenue, RPC sums of order.total + price_at_order) are integer MINOR units.
  const fmt = useCallback((amount: number) => formatCurrencyMinor(amount, currency), [currency]);
  const [period, setPeriod] = useSessionState<Period>('reports:period', '7d');
  // Hydration guard: useSessionState reads sessionStorage on the client, so the
  // first client render can pick a different branch than the server. Render the
  // loading branch until mounted so SSR and client-initial match.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Lot 2, decision 6 : avec `reports.menu` seul, la page ne montre que les
  // quantites vendues par plat. Aucun montant, aucun total, aucune fonction
  // d'argent appelee.
  const { can } = usePermissions();
  const withMoney = can('reports.money');

  const {
    data: reportData,
    isLoading: loading,
    error,
    refetch,
  } = useReportData(tenantId, period, timezone, withMoney);

  const dailyStats = reportData?.dailyStats ?? [];
  const topItems = reportData?.topItems ?? [];
  const categories = reportData?.categories ?? [];
  const serverStats = reportData?.serverStats ?? [];
  const summary = reportData?.summary ?? { revenue: 0, orders: 0, avgBasket: 0, tips: 0 };
  const previousSummary = reportData?.previousSummary ?? {
    revenue: 0,
    orders: 0,
    avgBasket: 0,
    tips: 0,
  };

  const periodDisplayLabel = useMemo(() => {
    const map: Record<Period, string> = {
      today: t('periodToday'),
      '7d': t('last7Days'),
      '30d': t('last30Days'),
      '90d': t('last90Days'),
      thisMonth: t('thisMonth'),
      lastMonth: t('lastMonth'),
      thisYear: t('thisYear'),
    };
    return map[period] ?? t('last7Days');
  }, [period, t]);

  const revenueTrend = useMemo(() => {
    const prev = previousSummary.revenue;
    // Base nulle: aucun pourcentage a afficher.
    if (prev === 0) return undefined;
    return Math.round(((summary.revenue - prev) / prev) * 100);
  }, [summary.revenue, previousSummary.revenue]);

  const ordersTrend = useMemo(() => {
    const prev = previousSummary.orders;
    // Base nulle: aucun pourcentage a afficher.
    if (prev === 0) return undefined;
    return Math.round(((summary.orders - prev) / prev) * 100);
  }, [summary.orders, previousSummary.orders]);

  const basketTrend = useMemo(() => {
    const prev = previousSummary.avgBasket;
    // Base nulle: aucun pourcentage a afficher.
    if (prev === 0) return undefined;
    return Math.round(((summary.avgBasket - prev) / prev) * 100);
  }, [summary.avgBasket, previousSummary.avgBasket]);

  // -- Export handlers -------------------------------------

  const { exporting, exportingCsv, handleExportPDF, handleExportCSV } = useReportExports({
    currency,
    fmt,
    periodDisplayLabel,
    summary,
    topItems,
    dailyStats,
    categories,
    withMoney,
  });

  // -- Render ----------------------------------------------

  if (error) {
    return (
      <ReportLoadError title={t('loadError')} retryLabel={t('retry')} onRetry={() => refetch()} />
    );
  }

  if (loading || !mounted) return <ReportsSkeleton />;

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <ReportsSummaryHeader
        fmt={fmt}
        period={period}
        setPeriod={setPeriod}
        summary={summary}
        revenueTrend={revenueTrend}
        ordersTrend={ordersTrend}
        basketTrend={basketTrend}
        exporting={exporting}
        exportingCsv={exportingCsv}
        onExportCSV={handleExportCSV}
        onExportPDF={handleExportPDF}
        withMoney={withMoney}
      />

      {/* -- Scrollable content -- */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
        <div className="space-y-4">
          {withMoney ? (
            <>
              {/* Chart & Top Items. xl et non lg: a 1024 barre depliee, le tiers de colonne
                  laissait 40 px aux noms des plats. */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
                <RevenueChartCard
                  dailyStats={dailyStats}
                  periodDisplayLabel={periodDisplayLabel}
                  fmt={fmt}
                  currency={currency}
                />
                <TopProductsCard topItems={topItems} fmt={fmt} />
              </div>

              {/* Product Ranking Table */}
              {topItems.length > 0 && <ProductRankingTable topItems={topItems} fmt={fmt} />}

              {/* Category Breakdown + Server Performance side by side */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <CategoryBreakdownCard categories={categories} fmt={fmt} />
                <ServerPerformanceCard serverStats={serverStats} fmt={fmt} />
              </div>
            </>
          ) : topItems.length > 0 ? (
            <ProductRankingTable topItems={topItems} fmt={fmt} />
          ) : (
            <AdminEmptyState icon={Chart03Icon} title={t('noData')} />
          )}
        </div>
      </div>
    </div>
  );
}
