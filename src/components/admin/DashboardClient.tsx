'use client';

import { useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations, useLocale } from 'next-intl';
import { useDashboardData } from '@/hooks/useDashboardData';
import { parseDashboardRange } from '@/hooks/queries/useDashboardStats';
import type { UseDashboardDataParams } from '@/hooks/useDashboardData';
import { getCurrencyConfig } from '@/lib/utils/currency';
import { formatCurrencyMinor, fromMinorUnits } from '@/lib/utils/money';
import type { CurrencyCode } from '@/types/admin.types';
import { usePermissions } from '@/hooks/usePermissions';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { dashboardCounter, moneyReadLevel } from '@/lib/auth/money-read-level';
import { ORDERS_PATH, orderLandingPath } from '@/lib/auth/order-landing-path';
import { Button } from '@/components/ui/button';
import { SectionCards, type SectionCardData } from './dashboard/SectionCards';
import { OrdersTable } from './dashboard/OrdersTable';
import { FirstStepsChecklist, type FirstStepsState } from './dashboard/FirstStepsChecklist';
import type { DashboardChannelSeries } from '@/types/dashboard.types';
import type { StaffPoste } from '@/types/permission.types';

type DashboardClientProps = Omit<UseDashboardDataParams, 'range'> & {
  establishmentType?: string;
  initialChannelBuckets?: DashboardChannelSeries;
  initialActiveTables?: { used: number; total: number };
  firstSteps?: FirstStepsState;
  /** Postes de depart de l'etablissement, pour l'aide de l'etape "equipe". */
  firstStepsTeamPostes?: StaffPoste[];
};

const EMPTY_CHANNELS: DashboardChannelSeries = { week: [], month: [], quarter: [] };

// Chart pulls in recharts (~100kb gz). Lazy-load it so the default admin bundle stays lean;
// placeholder reserves the card height to avoid layout shift while it streams in.
const RevenueChart = dynamic(() => import('./dashboard/RevenueChart').then((m) => m.RevenueChart), {
  ssr: false,
  loading: () => (
    <div className="h-[360px] w-full animate-pulse rounded-xl border border-[var(--border)] bg-[var(--card)]" />
  ),
});

export default function DashboardClient(props: DashboardClientProps) {
  const {
    tenantSlug,
    currency = 'XAF',
    initialChannelBuckets = EMPTY_CHANNELS,
    initialActiveTables = { used: 0, total: 0 },
    firstSteps,
    firstStepsTeamPostes,
  } = props;

  const t = useTranslations('admin');
  const locale = useLocale();

  const adminBase = `/sites/${tenantSlug}/admin`;
  // OrdersTable formats order.total_price, which is integer MINOR units.
  const fmtF = useCallback(
    (n: number) => formatCurrencyMinor(n, currency as CurrencyCode),
    [currency],
  );
  const currencySymbol = getCurrencyConfig(currency as CurrencyCode).symbol;

  // Periode du selecteur de l'en-tete: la liste est relue en base pour elle.
  const range = parseDashboardRange(useSearchParams().get('range'));
  const { stats, recentOrders, recentOrdersTotal, loading, handleStatusChange } = useDashboardData({
    ...props,
    range,
  });
  const { can, levels } = usePermissions();
  const showFin = can('reports.money');
  // Lot 2 : ce que le membre lit des commandes decide de ce que l'accueil montre.
  const level = moneyReadLevel(levels);
  const readsOrders = level === 'L1' || level === 'L1c';
  // Sans lecture des commandes du restaurant : ce que la tuile compte, et
  // l'ecran ou le membre travaille. Jamais un lien vers une page refusee, ni
  // un zero la ou la base refuse (voir dashboardCounter, orderLandingPath).
  const counter = readsOrders ? 'none' : dashboardCounter(levels);
  const landing = orderLandingPath(levels);
  const workScreen = landing === ORDERS_PATH ? 'floor' : landing === '/kitchen' ? 'kitchen' : null;

  // null on the server and during hydration, then the real minute (see hook).
  const nowMs = useMinuteClock();

  // -- KPI section cards
  // Depend on primitive stat values, not the whole `stats` object -
  // TanStack Query returns a fresh reference on every refetch even when
  // values are unchanged, which would defeat the memo otherwise.
  const revenueToday = stats.revenueToday;
  const ordersToday = stats.ordersToday;
  const activeCards = stats.activeCards;
  const revenueTrend = stats.revenueTrend;
  const ordersTrend = stats.ordersTrend;
  const ticketToday = stats.avgTicketToday;
  const ticketTrend = stats.avgTicketTrend;
  const activeTablesUsed = initialActiveTables.used;
  const activeTablesTotal = initialActiveTables.total;

  const sectionCards: SectionCardData[] = useMemo(() => {
    const fmtNum = (n: number) =>
      Math.round(n).toLocaleString(locale, { maximumFractionDigits: 0 });
    // Revenue/ticket KPIs come from sums of orders.total + tip_amount, which are
    // integer MINOR units. Convert to major before display (fmtNum + symbol).
    // Trends are unit-invariant ratios, so they need no conversion.
    const fmtMoney = (minor: number) => fmtNum(fromMinorUnits(minor, currency as CurrencyCode));
    const deltaText = (trend: number | undefined) =>
      trend === undefined ? undefined : `${trend >= 0 ? '+' : ''}${trend}%`;

    // Yesterday raw values are derived exactly from today + the trend %:
    // trend = (today - yesterday) / yesterday  =>  yesterday = today / (1 + trend/100)
    const revYest =
      revenueTrend !== undefined && revenueTrend !== -100
        ? revenueToday / (1 + revenueTrend / 100)
        : undefined;
    const ordYest =
      ordersTrend !== undefined && ordersTrend !== -100
        ? ordersToday / (1 + ordersTrend / 100)
        : undefined;

    const tablesTotal = activeTablesTotal || activeCards;

    const cards: SectionCardData[] = [
      {
        desc: t('revenueToday'),
        value: showFin ? fmtMoney(revenueToday) : '•••',
        unit: showFin ? ` ${currencySymbol}` : '',
        deltaText: deltaText(revenueTrend),
        up: (revenueTrend ?? 0) >= 0,
        // No prior-day data -> no trend to claim. Avoid showing "En hausse" on a 0/empty day.
        line1:
          revenueTrend === undefined ? t('kpiFlat') : revenueTrend >= 0 ? t('kpiUp') : t('kpiDown'),
        line2:
          revYest !== undefined && showFin
            ? t('kpiVsYesterdayValue', { value: `${fmtMoney(revYest)} ${currencySymbol}` })
            : t('pageSubtitle'),
      },
      {
        // Salle sans caisse : SES commandes. Cuisine : les tickets a preparer.
        desc:
          counter === 'own'
            ? t('myOrdersToday')
            : counter === 'kitchen'
              ? t('kitchenTicketsNow')
              : t('ordersToday'),
        value: String(ordersToday),
        deltaText: deltaText(ordersTrend),
        up: (ordersTrend ?? 0) >= 0,
        line1:
          ordersTrend === undefined ? t('kpiFlat') : ordersTrend >= 0 ? t('kpiUp') : t('kpiDown'),
        line2:
          ordYest !== undefined
            ? t('kpiOrdersYesterday', { value: fmtNum(ordYest) })
            : t('liveLabel'),
      },
      {
        desc: t('avgTicket'),
        value: showFin ? fmtMoney(ticketToday) : '•••',
        unit: showFin ? ` ${currencySymbol}` : '',
        deltaText: deltaText(ticketTrend),
        up: (ticketTrend ?? 0) >= 0,
        line1:
          ticketTrend === undefined
            ? t('kpiAvgFlat')
            : ticketTrend >= 0
              ? t('kpiAvgUp')
              : t('kpiAvgDown'),
        line2: t('kpiAvgFoot'),
      },
      {
        desc: t('activeTables'),
        value: String(activeTablesUsed),
        unit: ` / ${tablesTotal}`,
        deltaText:
          tablesTotal > 0 ? `${Math.round((activeTablesUsed / tablesTotal) * 100)}%` : undefined,
        up: true,
        line1: t('kpiTablesActive'),
        line2: t('kpiTablesFoot', { used: activeTablesUsed, total: tablesTotal }),
      },
    ];
    // Cuisine et membre sans droit ne lisent pas l'occupation des tables.
    const visible = level === 'L3' || level === 'L4' ? cards.slice(0, 3) : cards;
    // Aucun compteur lisible (ni commandes du restaurant, ni les siennes, ni
    // tickets) : la tuile est retiree, pas affichee a zero.
    return readsOrders || counter !== 'none' ? visible : visible.filter((_, i) => i !== 1);
  }, [
    t,
    locale,
    currency,
    currencySymbol,
    showFin,
    level,
    readsOrders,
    counter,
    revenueToday,
    ordersToday,
    activeCards,
    revenueTrend,
    ordersTrend,
    ticketToday,
    ticketTrend,
    activeTablesUsed,
    activeTablesTotal,
  ]);

  // -- Loading
  if (loading) {
    return (
      <div className="flex flex-col gap-5 p-4 sm:p-6 pb-12 xl:h-full xl:overflow-hidden xl:pb-4 animate-pulse">
        {/* Header row */}
        <div className="flex items-end justify-between gap-6 flex-wrap">
          <div>
            <div className="h-7 w-64 bg-app-elevated/30 rounded-lg" />
            <div className="h-4 w-48 bg-app-elevated/30 rounded mt-2" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-28 bg-app-elevated/30 rounded-md" />
            <div className="h-9 w-28 bg-app-elevated/30 rounded-md" />
            <div className="h-9 w-28 bg-app-elevated/30 rounded-md" />
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 bg-app-elevated/30 rounded-xl border border-app-border/50"
            />
          ))}
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_360px] gap-4 flex-1 min-h-0">
          <div className="flex flex-col gap-4">
            <div className="h-[220px] xl:h-[300px] bg-app-elevated/30 rounded-xl border border-app-border/50" />
            <div className="h-[240px] bg-app-elevated/30 rounded-xl border border-app-border/50" />
          </div>
          <div className="min-h-[240px] xl:h-full bg-app-elevated/30 rounded-xl border border-app-border/50" />
        </div>
      </div>
    );
  }

  return (
    <>
      {firstSteps && (
        <div className="px-3 pt-6 sm:px-5">
          <FirstStepsChecklist
            state={firstSteps}
            adminBase={adminBase}
            teamPostes={firstStepsTeamPostes}
          />
        </div>
      )}
      {/* Dashboard layout: the live orders table owns the full-height left column;
          the KPI cards (2 across) sit top-right with the revenue chart beneath them.
          Below xl everything stacks: KPI cards, then the orders, then the chart. */}
      <div className="grid grid-cols-1 gap-6 py-6 xl:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
        {/* KPI cards - tablet: first; desktop: top-right */}
        <div className="order-1 xl:col-start-2 xl:row-start-1 xl:self-start">
          <SectionCards cards={sectionCards} />
        </div>

        {/* Live orders - tablet: second; desktop: full-height left column */}
        <div className="order-2 min-w-0 px-3 sm:px-5 xl:col-start-1 xl:row-start-1 xl:row-span-2">
          {readsOrders ? (
            <OrdersTable
              orders={recentOrders}
              totalCount={recentOrdersTotal}
              formatValue={fmtF}
              locale={locale}
              adminBase={adminBase}
              nowMs={nowMs}
              onStatusChange={handleStatusChange}
            />
          ) : workScreen === null ? null : (
            // Sans lecture des commandes du restaurant : pas de liste amputee,
            // un renvoi vers l'ecran ou le membre travaille (et qu'il peut ouvrir).
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
              <p className="text-sm text-[var(--muted-foreground)]">
                {t(workScreen === 'kitchen' ? 'dashKitchenHint' : 'dashFloorHint')}
              </p>
              <Button asChild variant="outline" size="sm" className="mt-3">
                <Link href={`${adminBase}${landing}`}>
                  {t(workScreen === 'kitchen' ? 'dashKitchenCta' : 'dashFloorCta')}
                </Link>
              </Button>
            </div>
          )}
        </div>

        {/* Revenue chart - tablet: last; desktop: bottom-right. Money: hidden like
          the revenue KPI (reports.money), it showed an empty card to waiters. */}
        {showFin && (
          <div className="order-3 min-w-0 px-3 sm:px-5 xl:col-start-2 xl:row-start-2 xl:self-start">
            <RevenueChart
              series={initialChannelBuckets}
              formatValue={fmtF}
              locale={locale}
              labels={{
                title: t('chartRevenueTitle'),
                desc: t('chartRevenueDesc'),
                empty: t('chartRevenueEmpty'),
                surplace: t('channelSurplace'),
                emporter: t('channelEmporter'),
                range90d: t('range90d'),
                range30d: t('range30d'),
                range7d: t('range7d'),
                totalLabel: t('total90d'),
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}
