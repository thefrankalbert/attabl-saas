'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { fetchServiceDayOffsetMs, getServiceDayStart } from '@/lib/service-day';
import { logger } from '@/lib/logger';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';

type Period = 'today' | '7d' | '30d' | '90d' | 'thisMonth' | 'lastMonth' | 'thisYear';

interface DailyStats {
  date: string;
  revenue: number;
  orders: number;
}

interface TopItem {
  id: string;
  name: string;
  quantity: number;
  /** `null` sans `reports.money` : la base ne rend aucun montant (lot 2, decision 6). */
  revenue: number | null;
}

interface CategoryBreakdown {
  category: string;
  revenue: number;
  percentage: number;
}

interface ServerStats {
  serverName: string;
  orders: number;
  revenue: number;
  avgOrder: number;
  tips: number;
}

interface ReportSummaryShape {
  revenue: number;
  orders: number;
  avgBasket: number;
  tips: number;
}

interface ReportData {
  dailyStats: DailyStats[];
  topItems: TopItem[];
  categories: CategoryBreakdown[];
  serverStats: ServerStats[];
  summary: ReportSummaryShape;
  previousSummary: ReportSummaryShape;
}

/** Annee, mois (1-12) et jour du calendrier du restaurant a l'instant `at`. */
function localYmd(timezone: string, at: Date): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((x) => x.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/**
 * Bornes d'une periode de rapport, au calendrier du RESTAURANT (fuseau
 * `timezone`, resolu par resolveTenantTimezone), jamais a celui de l'appareil:
 * un gerant dont le telephone est regle sur un autre fuseau voyait une
 * "journee" decalee (contre-audit du lot 4). Les bornes sont des instants
 * absolus (ISO avec Z). La periode precedente est contigue (prevEnd = start - 1 ms).
 *
 * `dayOffsetMs` : heure de bascule de la journee de SERVICE (lot 2, decision
 * 7 ; voir service-day.ts). Chaque journee commence a cette heure, et le
 * calendrier (mois, annee) est lu a "maintenant moins la bascule" : a 02:00 le
 * 1er, un bar est encore dans la derniere journee du mois precedent. 0 = minuit.
 */
export function getDateRange(p: Period, timezone: string, dayOffsetMs = 0) {
  const now = new Date();
  const dayStart = (daysAgo: number, at: Date = now) =>
    getServiceDayStart(timezone, dayOffsetMs, daysAgo, at);
  const ymd = (at: Date) => localYmd(timezone, new Date(at.getTime() - dayOffsetMs));
  let start: Date;
  let end: Date = now;

  switch (p) {
    case 'today':
      start = dayStart(0);
      break;
    case '30d':
      start = dayStart(29);
      break;
    case '90d':
      start = dayStart(89);
      break;
    case 'thisMonth':
      start = dayStart(ymd(now).d - 1);
      break;
    case 'lastMonth': {
      // Toute la journee du dernier jour du mois precedent, jusqu'a la
      // derniere milliseconde avant minuit (heure du restaurant).
      const monthStart = dayStart(ymd(now).d - 1);
      end = new Date(monthStart.getTime() - 1);
      start = dayStart(ymd(end).d - 1, end);
      break;
    }
    case 'thisYear': {
      const { y, m, d } = ymd(now);
      start = dayStart(Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000));
      break;
    }
    case '7d':
    default:
      start = dayStart(6);
  }

  const daysDiff = Math.max(
    Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
    1,
  );
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = dayStart(daysDiff - 1, prevEnd);

  return {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    prevStartDate: prevStart.toISOString(),
    prevEndDate: prevEnd.toISOString(),
  };
}

/**
 * Normalize the get_order_summary RPC result into the summary shape.
 * get_order_summary is a RETURNS TABLE function, so supabase-js returns `data`
 * as an array of rows ([{ total_revenue, ... }]) - reading it as a bare object
 * yields undefined for every field and silently zeroes the KPI cards. Read the
 * first row; tolerate a bare object in case a caller ever uses .single().
 */
export function parseOrderSummary(data: unknown): ReportSummaryShape {
  const row = (Array.isArray(data) ? data[0] : data) as {
    total_revenue?: number;
    total_orders?: number;
    avg_basket?: number;
    total_tips?: number;
  } | null;
  return {
    revenue: Number(row?.total_revenue) || 0,
    orders: Number(row?.total_orders) || 0,
    avgBasket: Math.round(Number(row?.avg_basket) || 0),
    // Pourboires des commandes soldees sur la periode (orders.paid_at). Ce n'est
    // pas une part de `revenue`, qui suit la date de chaque ligne du registre.
    tips: Number(row?.total_tips) || 0,
  };
}

/**
 * Normalize get_server_performance rows (server_id, server_name, orders,
 * revenue, tips - ordered by orders desc). avgOrder is cheap client-side math.
 * `tips` defaults to 0 so an older function without the column still renders.
 */
export function parseServerPerformance(data: unknown): ServerStats[] {
  if (!Array.isArray(data)) return [];
  return (data as { server_name: string; orders: number; revenue: number; tips?: number }[]).map(
    (s) => {
      const orders = Number(s.orders) || 0;
      const revenue = Number(s.revenue) || 0;
      return {
        serverName: s.server_name,
        orders,
        revenue,
        avgOrder: orders > 0 ? Math.round(revenue / orders) : 0,
        tips: Number(s.tips) || 0,
      };
    },
  );
}

const EMPTY_SUMMARY: ReportSummaryShape = { revenue: 0, orders: 0, avgBasket: 0, tips: 0 };

/** get_top_items : `revenue` est NULL pour qui n'a pas `reports.money`. */
export function parseTopItems(data: unknown): TopItem[] {
  const rawTop = (Array.isArray(data) ? data : []) as {
    item_id: string;
    item_name: string;
    quantity_sold: number;
    revenue: number | null;
  }[];
  return rawTop.map((t) => ({
    id: t.item_id,
    name: t.item_name,
    quantity: Number(t.quantity_sold) || 0,
    revenue: t.revenue === null || t.revenue === undefined ? null : Number(t.revenue) || 0,
  }));
}

/**
 * Fetch report data using Supabase RPCs.
 * Matches the queries in ReportsClient loadData().
 *
 * `withMoney` = le membre a `reports.money`. Sans lui (rapports de la carte,
 * `reports.menu`), SEULE la fonction de carte `get_top_items` est appelee :
 * aucune fonction d'argent, aucun abonnement a `orders`.
 */
export function useReportData(
  tenantId: string,
  period: Period,
  timezone: string,
  withMoney = true,
) {
  const queryClient = useQueryClient();

  const query = useQuery<ReportData>({
    queryKey: ['report-data', tenantId, period, timezone, withMoney],
    queryFn: async () => {
      const supabase = createClient();
      const { startDate, endDate, prevStartDate, prevEndDate } = getDateRange(
        period,
        timezone,
        await fetchServiceDayOffsetMs(supabase, tenantId, timezone),
      );

      if (!withMoney) {
        const { data, error } = await supabase.rpc('get_top_items', {
          p_tenant_id: tenantId,
          p_start_date: startDate,
          p_end_date: endDate,
          p_limit: 20,
        });
        if (error) {
          logger.error('RPC failure in menu report data', error);
          throw error;
        }
        return {
          dailyStats: [],
          topItems: parseTopItems(data),
          categories: [],
          serverStats: [],
          summary: EMPTY_SUMMARY,
          previousSummary: EMPTY_SUMMARY,
        };
      }

      let dailyRes, topRes, summaryRes, prevSummaryRes;
      try {
        [dailyRes, topRes, summaryRes, prevSummaryRes] = await Promise.all([
          // Une barre par journee de SERVICE du restaurant (la base lit son
          // fuseau et son heure de bascule) : une vente de 02:00 va sur la barre
          // de la veille, comme dans le total de la periode.
          supabase.rpc('get_daily_revenue', {
            p_tenant_id: tenantId,
            p_start_date: startDate,
            p_end_date: endDate,
            p_timezone: timezone,
          }),
          supabase.rpc('get_top_items', {
            p_tenant_id: tenantId,
            p_start_date: startDate,
            p_end_date: endDate,
            p_limit: 5,
          }),
          supabase.rpc('get_order_summary', {
            p_tenant_id: tenantId,
            p_start_date: startDate,
            p_end_date: endDate,
          }),
          supabase.rpc('get_order_summary', {
            p_tenant_id: tenantId,
            p_start_date: prevStartDate,
            p_end_date: prevEndDate,
          }),
        ]);
      } catch (err) {
        logger.error('Failed to fetch report data', err);
        throw err;
      }

      // Throw on RPC failure so React Query can surface the error
      const rpcError = dailyRes.error || topRes.error || summaryRes.error || prevSummaryRes.error;
      if (rpcError) {
        logger.error('RPC failure in report data', rpcError);
        throw rpcError;
      }

      // Category breakdown + server stats - aggregated server-side (RPC) so the
      // payload is proportional to categories/servers, not order volume. Both
      // independent, run in parallel.
      const [categoryRes, serverRes] = await Promise.all([
        supabase.rpc('get_category_breakdown', {
          p_tenant_id: tenantId,
          p_start_date: startDate,
          p_end_date: endDate,
        }),
        supabase.rpc('get_server_performance', {
          p_tenant_id: tenantId,
          p_start_date: startDate,
          p_end_date: endDate,
        }),
      ]);

      // Process daily stats (RPC returns: day, revenue, order_count)
      const rawDaily = (dailyRes.data || []) as {
        day: string;
        revenue: number;
        order_count: number;
      }[];
      const dailyStats = rawDaily.map((d) => ({
        date: d.day,
        revenue: Number(d.revenue) || 0,
        orders: Number(d.order_count) || 0,
      }));

      // Process top items (RPC returns: item_id, item_name, quantity_sold, revenue)
      const topItems = parseTopItems(topRes.data);

      // Process summary + previous period. get_order_summary is a RETURNS TABLE
      // RPC, so supabase-js returns `data` as an array of rows ([{...}]), not a
      // single object - parseOrderSummary reads the first row.
      const summary = parseOrderSummary(summaryRes.data);
      const previousSummary = parseOrderSummary(prevSummaryRes.data);

      // Category breakdown (RPC returns: category, revenue - ordered by revenue).
      // Percentages are cheap client-side math over a handful of rows.
      let categories: CategoryBreakdown[] = [];
      if (!categoryRes.error && categoryRes.data) {
        const rows = categoryRes.data as { category: string; revenue: number }[];
        const totalCatRevenue = rows.reduce((sum, r) => sum + (Number(r.revenue) || 0), 0);
        categories = rows.map((r) => {
          const revenue = Number(r.revenue) || 0;
          return {
            category: r.category,
            revenue,
            percentage: totalCatRevenue > 0 ? Math.round((revenue / totalCatRevenue) * 100) : 0,
          };
        });
      }

      // Server performance: rows ordered by orders desc (see parseServerPerformance).
      const serverStats = serverRes.error ? [] : parseServerPerformance(serverRes.data);

      return { dailyStats, topItems, categories, serverStats, summary, previousSummary };
    },
    enabled: !!tenantId,
    staleTime: 2 * 60 * 1000,
  });

  // Keep reports fresh during service, like the dashboard. A sale (orders
  // INSERT) or a payment/status flip (orders UPDATE - payment_status is an
  // orders column) invalidates the report bundle. Debounced because the RPC
  // bundle is heavy, so a burst of orders collapses into a single refetch.
  const invalidateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleInvalidate = useCallback(() => {
    if (invalidateTimer.current) clearTimeout(invalidateTimer.current);
    invalidateTimer.current = setTimeout(() => {
      invalidateTimer.current = null;
      queryClient.invalidateQueries({ queryKey: ['report-data', tenantId] });
    }, 800);
  }, [queryClient, tenantId]);

  useEffect(
    () => () => {
      if (invalidateTimer.current) clearTimeout(invalidateTimer.current);
    },
    [],
  );

  useRealtimeSubscription({
    channelName: `reports_${tenantId}`,
    table: 'orders',
    filter: `tenant_id=eq.${tenantId}`,
    event: '*',
    onChange: scheduleInvalidate,
    enabled: !!tenantId && withMoney,
  });

  return query;
}
