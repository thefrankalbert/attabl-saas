'use client';

import { useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Chair01Icon,
  Coins01Icon,
  DivideSignIcon,
  ShoppingBag01Icon,
} from '@hugeicons/core-free-icons';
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
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionCards, type SectionCardData } from './dashboard/SectionCards';
import { OrdersTable } from './dashboard/OrdersTable';
import { FirstStepsChecklist, type FirstStepsState } from './dashboard/FirstStepsChecklist';
import {
  CategoryInsightCard,
  TopDishesInsightCard,
  type DashboardInsightProps,
} from './dashboard/DashboardInsights';
import type { DashboardChannelSeries } from '@/types/dashboard.types';
import type { StaffPoste } from '@/types/permission.types';

type DashboardClientProps = Omit<UseDashboardDataParams, 'range'> & {
  establishmentType?: string;
  initialChannelBuckets?: DashboardChannelSeries;
  initialActiveTables?: { used: number; total: number };
  firstSteps?: FirstStepsState;
  /** Postes de depart de l'etablissement, pour l'aide de l'etape "equipe". */
  firstStepsTeamPostes?: StaffPoste[];
  /**
   * Le plan ouvre les rapports (decide par la page serveur avec
   * `canAccessFeature('canAccessReports', ...)`). Faux = les syntheses montrent
   * leur etat verrouille, sans aucun appel a la base.
   */
  reportsAvailable?: boolean;
};

const EMPTY_CHANNELS: DashboardChannelSeries = { week: [], month: [], quarter: [] };

// Chart pulls in recharts (~100kb gz). Lazy-load it so the default admin bundle stays lean;
// placeholder reserves the card height to avoid layout shift while it streams in.
const RevenueChart = dynamic(() => import('./dashboard/RevenueChart').then((m) => m.RevenueChart), {
  ssr: false,
  loading: () => <Skeleton className="h-[392px] w-full rounded-xl" />,
});

export default function DashboardClient(props: DashboardClientProps) {
  const {
    tenantSlug,
    currency = 'XAF',
    initialChannelBuckets = EMPTY_CHANNELS,
    initialActiveTables = { used: 0, total: 0 },
    firstSteps,
    firstStepsTeamPostes,
    reportsAvailable = false,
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

  // Les cartes suivent le selecteur de l'en-tete ; sans lecture complete (L1),
  // le hook ne lit que la journee en cours.
  const period = level === 'L1' ? range : 'today';
  const revenueUnavailable = !!stats.revenueUnavailable;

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
    // Pourcentages selon la langue ("+12,4 %" en francais), signe explicite sauf zero.
    const percentFmt = new Intl.NumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
      signDisplay: 'exceptZero',
    });
    const deltaText = (trend: number | undefined) =>
      trend === undefined ? undefined : percentFmt.format(trend / 100);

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
    const isToday = period === 'today';
    const periodName = t(
      period === 'yesterday' ? 'periodYesterday' : period === '7d' ? 'period7d' : 'period30d',
    );
    const moneyValue = (minor: number) =>
      !showFin ? '•••' : revenueUnavailable ? '-' : fmtMoney(minor);
    const moneyUnit = showFin && !revenueUnavailable ? ` ${currencySymbol}` : '';

    const cards: SectionCardData[] = [
      {
        desc: isToday ? t('revenueToday') : t('revenuePeriod'),
        icon: Coins01Icon,
        value: moneyValue(revenueToday),
        masked: !showFin,
        unit: moneyUnit,
        deltaText: deltaText(revenueTrend),
        up: (revenueTrend ?? 0) >= 0,
        // No prior-day data -> no trend to claim. Avoid showing "En hausse" on a 0/empty day.
        line1: !isToday
          ? periodName
          : revenueTrend === undefined
            ? t('kpiFlat')
            : revenueTrend >= 0
              ? t('kpiUp')
              : t('kpiDown'),
        line2: !isToday
          ? t('kpiRevenuePeriodFoot')
          : revYest !== undefined && showFin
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
              : isToday
                ? t('ordersToday')
                : t('ordersPeriod'),
        icon: ShoppingBag01Icon,
        value: stats.ordersUnavailable ? '-' : String(ordersToday),
        deltaText: deltaText(ordersTrend),
        up: (ordersTrend ?? 0) >= 0,
        line1: !isToday
          ? periodName
          : ordersTrend === undefined
            ? t('kpiFlat')
            : ordersTrend >= 0
              ? t('kpiUp')
              : t('kpiDown'),
        line2: !isToday
          ? t('kpiOrdersPeriodFoot')
          : ordYest !== undefined
            ? t('kpiOrdersYesterday', { value: fmtNum(ordYest) })
            : t('liveLabel'),
      },
      {
        desc: t('avgTicket'),
        icon: DivideSignIcon,
        value: moneyValue(ticketToday),
        masked: !showFin,
        unit: moneyUnit,
        deltaText: deltaText(ticketTrend),
        up: (ticketTrend ?? 0) >= 0,
        line1: !isToday
          ? periodName
          : ticketTrend === undefined
            ? t('kpiAvgFlat')
            : ticketTrend >= 0
              ? t('kpiAvgUp')
              : t('kpiAvgDown'),
        line2: isToday ? t('kpiAvgFoot') : t('kpiAvgPeriodFoot'),
      },
      {
        desc: t('activeTables'),
        icon: Chair01Icon,
        tone: 'neutral',
        value: String(activeTablesUsed),
        unit: ` ${t('kpiTablesOutOf', { total: tablesTotal })}`,
        deltaText:
          tablesTotal > 0
            ? new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
                activeTablesUsed / tablesTotal,
              )
            : undefined,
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
    stats.ordersUnavailable,
    activeCards,
    revenueTrend,
    ordersTrend,
    ticketToday,
    ticketTrend,
    activeTablesUsed,
    activeTablesTotal,
    period,
    revenueUnavailable,
  ]);

  // -- Insights (L1 seulement): lus cote client pour la periode du selecteur
  const canViewMenu = can('reports.menu');
  const compactValue = (minor: number) =>
    new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
      fromMinorUnits(minor, currency as CurrencyCode),
    );
  const insightProps: DashboardInsightProps = {
    tenantId: props.tenantId,
    timeZone: props.timeZone,
    range,
    level,
    adminBase,
    establishmentType: props.establishmentType,
    canViewRevenue: showFin,
    canViewMenu,
    reportsAvailable,
    canOpenReports: canOpenAdminSubPath('/reports', levels),
    canOpenSubscription: canOpenAdminSubPath('/subscription', levels),
    formatValue: fmtF,
    compactValue,
  };
  const showTopDishes = showFin && canViewMenu;

  // -- Loading
  if (loading) {
    return (
      <div className="grid gap-4 p-4 md:p-6" aria-busy="true">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[136px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-[392px] rounded-xl" />
        <Skeleton className="h-[320px] rounded-xl" />
      </div>
    );
  }

  const ordersBlock = readsOrders ? (
    <OrdersTable
      orders={recentOrders}
      totalCount={recentOrdersTotal}
      formatValue={fmtF}
      restaurantName={props.tenantName}
      locale={locale}
      adminBase={adminBase}
      nowMs={nowMs}
      onStatusChange={handleStatusChange}
    />
  ) : workScreen === null ? null : (
    // Sans lecture des commandes du restaurant : pas de liste amputee,
    // un renvoi vers l'ecran ou le membre travaille (et qu'il peut ouvrir).
    <Card>
      <CardContent className="p-5">
        <p className="text-sm text-muted-foreground">
          {t(workScreen === 'kitchen' ? 'dashKitchenHint' : 'dashFloorHint')}
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link href={`${adminBase}${landing}`}>
            {t(workScreen === 'kitchen' ? 'dashKitchenCta' : 'dashFloorCta')}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );

  return (
    <div className="grid gap-4 p-4 md:p-6">
      {firstSteps && (
        <FirstStepsChecklist
          state={firstSteps}
          adminBase={adminBase}
          teamPostes={firstStepsTeamPostes}
        />
      )}

      <SectionCards cards={sectionCards} />

      {/* Money: hidden like the revenue KPI (reports.money). A card the base refuses
          to this member is not rendered, and the chart then takes the whole row. */}
      {showFin && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0 xl:only:col-span-2" data-testid="dashboard-revenue-chart">
            <RevenueChart
              series={initialChannelBuckets}
              formatValue={fmtF}
              locale={locale}
              labels={{
                title: t('chartSalesTitle'),
                empty: t('chartRevenueEmpty'),
                surplace: t('channelSurplace'),
                emporter: t('channelEmporter'),
                range90d: t('range90d'),
                rangeGroup: t('periodLabel'),
                range30d: t('range30d'),
                range7d: t('range7d'),
                partialWeek: t('chartPartialWeek'),
                weekOf: (date: string) => t('chartWeekOf', { date }),
              }}
            />
          </div>
          <CategoryInsightCard {...insightProps} />
        </div>
      )}

      {(ordersBlock || showTopDishes) && (
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_380px]">
          {ordersBlock && (
            <div className="min-w-0 2xl:only:col-span-2" data-testid="dashboard-orders">
              {ordersBlock}
            </div>
          )}
          {showTopDishes && <TopDishesInsightCard {...insightProps} />}
        </div>
      )}
    </div>
  );
}
