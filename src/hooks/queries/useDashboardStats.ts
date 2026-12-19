'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { logger } from '@/lib/logger';
import { getDayStartInZone } from '@/lib/timezones';
import { averageLedgerTicket, sumLedgerNet, type LedgerRow } from '@/lib/orders/revenue';
import type { DashboardStats, Order } from '@/types/admin.types';
import type { DashboardCounter, MoneyReadLevel } from '@/lib/auth/money-read-level';
import { fetchRestaurantDayStart, serviceDayOffsetMs } from '@/lib/service-day';
import { dashboardRangeBounds, inclusiveEnd, type DashboardRange } from '@/lib/dashboard/range';
import { kitchenActiveSince } from '@/lib/kitchen/fetch-kitchen-orders';

interface DashboardData {
  stats: DashboardStats;
  recentOrders: Order[];
  /**
   * Nombre TOTAL de commandes de la periode. La liste s'arrete a
   * RECENT_ORDERS_LIMIT: l'ecart est annonce au lieu d'etre tu (contre-audit
   * du lot 4, meme defaut que DASH-03).
   */
  recentOrdersTotal: number;
}

export type { DashboardRange };

/** Lignes de la liste des commandes, pour la periode choisie. */
export const RECENT_ORDERS_LIMIT = 200;

export function parseDashboardRange(value: string | null | undefined): DashboardRange {
  return value === 'yesterday' || value === '7d' || value === '30d' ? value : 'today';
}

/** Debut de journee du restaurant; sans fuseau connu, minuit de l'appareil (ancien comportement). */
function dayStart(timeZone: string | undefined, daysAgo: number): Date {
  if (timeZone) return getDayStartInZone(timeZone, daysAgo);
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Safely execute a Supabase query, returning null on failure instead of throwing. */
async function safeQuery<T>(
  queryFn: () => PromiseLike<{ data: T | null; error: unknown; count?: number | null }>,
  label: string,
): Promise<{ data: T | null; count: number | null }> {
  try {
    const res = await queryFn();
    if (res.error) {
      logger.warn(`[Dashboard] Query "${label}" failed`, { error: res.error });
      return { data: null, count: null };
    }
    return { data: res.data, count: (res.count as number) ?? null };
  } catch (err) {
    logger.warn(`[Dashboard] Query "${label}" threw`, { error: err });
    return { data: null, count: null };
  }
}

type BrowserClient = ReturnType<typeof createClient>;

/**
 * Tableau de bord d'un membre qui ne lit pas les commandes du restaurant
 * (lot 2) : salle sans caisse (L2), cuisine (L3), aucun droit (L4). Aucune
 * requete sur `orders`, `payments` ni `order_items`.
 */
async function fetchWithoutOrders(
  supabase: BrowserClient,
  tenantId: string,
  counter: DashboardCounter,
  today: Date,
): Promise<DashboardData> {
  const [itemsRes, venuesRes, countRes] = await Promise.all([
    safeQuery(
      () =>
        supabase
          .from('menu_items')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('is_available', true),
      'activeItems',
    ),
    safeQuery(
      () =>
        supabase
          .from('venues')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('is_active', true),
      'activeVenues',
    ),
    counter === 'own'
      ? // Ses commandes du jour (droit `reports.own`).
        safeQuery<{ nature: string; nombre: number }[]>(
          () =>
            supabase.rpc('get_my_sales', {
              p_tenant_id: tenantId,
              p_start: today.toISOString(),
              p_end: new Date().toISOString(),
            }),
          'mySales',
        ).then((res) => Number(res.data?.find((r) => r.nature === 'commandes')?.nombre) || 0)
      : counter === 'kitchen'
        ? // Tickets a preparer : la vue de cuisine, sans montant, sur les memes
          // 24 heures glissantes que l'ecran cuisine (meme nombre des deux cotes).
          safeQuery(
            () =>
              supabase
                .from('kitchen_orders')
                .select('id', { count: 'exact', head: true })
                .eq('tenant_id', tenantId)
                .in('status', ['pending', 'preparing', 'ready'])
                .gte('created_at', kitchenActiveSince()),
            'kitchenTickets',
          ).then((res) => res.count || 0)
        : Promise.resolve(0),
  ]);

  return {
    stats: {
      ordersToday: countRes,
      revenueToday: 0,
      avgTicketToday: 0,
      activeItems: itemsRes.count || 0,
      activeCards: venuesRes.count || 0,
    },
    recentOrders: [],
    recentOrdersTotal: 0,
  };
}

const LEDGER_PAGE = 1000;

/**
 * Fetch dashboard stats: today's orders, revenue, active items, active venues,
 * recent orders with items, and low-stock ingredients.
 *
 * Each query is isolated so a single failure cannot block other charts from loading.
 */
export function useDashboardStats(
  tenantId: string,
  /**
   * `reports.money` effectif. Sans lui, le serveur masque deja le chiffre
   * d'affaires de la page; ce rafraichissement client le recalculait 30 s plus
   * tard (le chef voyait la recette du jour). Sans ce droit, les montants ne
   * sont ni demandes ni calcules: seuls les comptes de commandes restent.
   */
  canViewRevenue: boolean,
  initialData?: DashboardData,
  timeZone?: string,
  /**
   * Periode de la liste des commandes. Elle est lue EN BASE, dans le fuseau du
   * restaurant: le selecteur filtrait les 12 dernieres commandes deja chargees,
   * a minuit de l'appareil ("Hier: 0 commande" des la 13e commande du jour).
   * Audit d'equipe du 2026-11-27, dashboard N1.
   */
  range: DashboardRange = 'today',
  /**
   * Niveau de lecture de l'argent (lot 2, `moneyReadLevel`). Il decide QUELLES
   * requetes partent, pour ne jamais afficher un total que la base ampute :
   *   L1  tout, comme avant ;
   *   L1c les commandes de la journee de SERVICE (borne lue en base par
   *       `get_service_day_start`, pas minuit), sans comparaison avec la veille ;
   *   L2  `get_my_sales` seulement ; L3 le nombre de tickets des vues de cuisine ;
   *   L4  rien. Sans L1 ni L1c : aucune requete sur `orders` ni `payments`.
   */
  level: MoneyReadLevel = canViewRevenue ? 'L1' : 'L1c',
  /** Tuile de qui ne lit pas les commandes du restaurant (`dashboardCounter`). */
  counter: DashboardCounter = level === 'L2' ? 'own' : level === 'L3' ? 'kitchen' : 'none',
) {
  // Sans `reports.money`, seule la journee en cours est lisible en entier.
  const effectiveRange: DashboardRange = level === 'L1' ? range : 'today';
  return useQuery<DashboardData>({
    queryKey: ['dashboard-stats', tenantId, canViewRevenue, effectiveRange, level, counter],
    queryFn: async () => {
      const supabase = createClient();
      const range = effectiveRange;
      // Meme journee que la page serveur : la journee de SERVICE du restaurant
      // (lot 2, decision 7), lue en base. Sans reponse, minuit du restaurant.
      // Lue seulement par qui s'en sert : la caisse a sa propre borne (plus
      // bas), la cuisine compte sur 24 heures glissantes, L4 ne lit rien.
      const midnight = dayStart(timeZone, 0);
      const usesServiceDay = level === 'L1' || (level !== 'L1c' && counter === 'own');
      let today =
        (usesServiceDay ? await fetchRestaurantDayStart(supabase, tenantId) : null) ?? midnight;
      const shift = today.getTime() - midnight.getTime();
      const serviceDay = (daysAgo: number) =>
        new Date(dayStart(timeZone, daysAgo).getTime() + shift);
      const yesterday = serviceDay(1);

      if (level !== 'L1' && level !== 'L1c') {
        return fetchWithoutOrders(supabase, tenantId, counter, today);
      }
      if (level === 'L1c') {
        // La base et l'ecran parlent de la MEME journee (decision 7 : heure
        // reglable par restaurant). Ce filtre explicite sert aussi l'index.
        const { data: serviceDayStart } = await supabase.rpc('get_service_day_start', {
          p_tenant_id: tenantId,
        });
        if (typeof serviceDayStart === 'string') today = new Date(serviceDayStart);
      }
      // Bornes de la periode: la fonction partagee avec les syntheses (journees de
      // service du restaurant). Sans fuseau connu, l'ancien calcul sur minuit de l'appareil.
      let rangeStart: Date;
      let rangeEnd: Date | null;
      if (timeZone) {
        const bounds = dashboardRangeBounds(range, timeZone, serviceDayOffsetMs(today, timeZone));
        // "Aujourd'hui" garde la borne rendue par la base (L1c: `get_service_day_start`).
        rangeStart = range === 'today' ? today : bounds.start;
        // Fin ouverte (maintenant) = pas de borne haute, comme avant.
        rangeEnd = range === 'yesterday' ? bounds.endExclusive : null;
      } else {
        rangeStart =
          range === 'yesterday'
            ? yesterday
            : range === '7d'
              ? serviceDay(6)
              : range === '30d'
                ? serviceDay(29)
                : today;
        rangeEnd = range === 'yesterday' ? today : null;
      }

      // -- Fire all queries in parallel with individual error isolation --
      const [ordersRes, itemsRes, venuesRes, recentRes, yesterdayRes] = await Promise.all([
        // Today's orders for stats
        safeQuery(
          () =>
            supabase
              .from('orders')
              // Colonnes d'argent lues seulement par qui a le droit de les voir.
              .select('id, status, payment_status, created_at')
              .eq('tenant_id', tenantId)
              .gte('created_at', today.toISOString()),
          'todayOrders',
        ),
        // Active items count
        safeQuery(
          () =>
            supabase
              .from('menu_items')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', tenantId)
              .eq('is_available', true),
          'activeItems',
        ),
        // Active venues count
        safeQuery(
          () =>
            supabase
              .from('venues')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', tenantId)
              .eq('is_active', true),
          'activeVenues',
        ),
        // Commandes de la periode choisie, avec leurs plats
        safeQuery(() => {
          const query = supabase
            .from('orders')
            .select(
              `id, order_number, table_number, status, total, tip_amount, created_at, ready_at, service_type, payment_status,
               order_items(id, quantity, price_at_order, menu_items(name))`,
              { count: 'exact' },
            )
            .eq('tenant_id', tenantId)
            .gte('created_at', rangeStart.toISOString());
          return (rangeEnd ? query.lt('created_at', rangeEnd.toISOString()) : query)
            .order('created_at', { ascending: false })
            .limit(RECENT_ORDERS_LIMIT);
        }, 'recentOrders'),
        // Yesterday's orders for trend comparison. Poste de caisse : la veille
        // n'est lisible qu'en partie (ses propres commandes, les non soldees),
        // la comparaison serait fausse. Elle n'est pas demandee.
        level === 'L1'
          ? safeQuery(
              () =>
                supabase
                  .from('orders')
                  .select('id, status, payment_status')
                  .eq('tenant_id', tenantId)
                  .gte('created_at', yesterday.toISOString())
                  .lt('created_at', today.toISOString()),
              'yesterdayOrders',
            )
          : Promise.resolve({ data: null, count: null }),
      ]);

      // Money received (payments ledger, owner decision C-041 - see
      // src/lib/orders/revenue.ts). Not even requested without `reports.money`.
      type LedgerEntry = LedgerRow & { order_id?: string | null; created_at?: string };
      const recentPaymentsRes = !canViewRevenue
        ? { data: null, count: null }
        : await safeQuery<LedgerEntry[]>(
            () =>
              supabase
                .from('payments')
                .select('order_id, amount, status, created_at')
                .eq('tenant_id', tenantId)
                .gte('created_at', yesterday.toISOString()),
            'recentPayments',
          );
      const recentPayments = recentPaymentsRes.data || [];
      const paymentsBetween = (from: Date, to?: Date) =>
        recentPayments.filter((p) => {
          const at = p.created_at ? new Date(p.created_at) : null;
          return !!at && at >= from && (!to || at < to);
        });
      const todayPayments = paymentsBetween(today);
      const yesterdayPayments = paymentsBetween(yesterday, today);

      // -- Build stats from isolated results --
      const ordersData = (ordersRes.data || []) as unknown as Array<Record<string, unknown>>;
      const stats: DashboardStats = {
        ordersToday: ordersData.length,
        // Revenue = money received today (payments ledger, shared with the SSR
        // dashboard and the reporting RPCs via src/lib/orders/revenue.ts).
        // Sans `reports.money`, le registre n'est pas lu: on l'ecrit aussi ici
        // pour ne jamais dependre de ce detail de requete.
        revenueToday: canViewRevenue ? sumLedgerNet(todayPayments) : 0,
        avgTicketToday: canViewRevenue ? averageLedgerTicket(todayPayments) : 0,
        activeItems: itemsRes.count || 0,
        activeCards: venuesRes.count || 0,
      };

      const recentOrders: Order[] = ((recentRes.data || []) as Record<string, unknown>[]).map(
        (order) => ({
          id: order.id as string,
          tenant_id: tenantId,
          order_number: (order.order_number as string) || undefined,
          table_number: (order.table_number as string) || 'N/A',
          status: ((order.status as string) || 'pending') as Order['status'],
          total_price: Number(order.total || 0),
          tip_amount: Number(order.tip_amount || 0),
          created_at: order.created_at as string,
          ready_at: (order.ready_at as string | null) ?? null,
          service_type: (order.service_type as Order['service_type']) || undefined,
          payment_status: (order.payment_status as Order['payment_status']) || undefined,
          items: ((order.order_items as Array<Record<string, unknown>>) || []).map(
            (item: Record<string, unknown>) => ({
              id: item.id as string,
              name: ((item.menu_items as Record<string, unknown>)?.name as string) || 'Unknown',
              quantity: item.quantity as number,
              price: item.price_at_order as number,
            }),
          ),
        }),
      );

      // -- Trend calculations --
      const yesterdayOrders = (yesterdayRes.data || []) as unknown as Array<
        Record<string, unknown>
      >;
      const yesterdayRevenue = sumLedgerNet(yesterdayPayments);
      const yesterdayCount = yesterdayOrders.length;

      const recentTotal = recentRes.count ?? recentOrders.length;

      // Autre periode qu'aujourd'hui : les cartes parlent de la meme periode que
      // la liste. L'argent vient de la fonction des rapports (agregee en base,
      // sans le plafond de lignes de PostgREST). Pas de tendance "vs hier".
      if (range !== 'today') {
        stats.ordersToday = recentTotal;
        if (canViewRevenue) {
          const { data } = await safeQuery<{ total_revenue: number; avg_basket: number }[]>(
            () =>
              supabase.rpc('get_order_summary', {
                p_tenant_id: tenantId,
                p_start_date: rangeStart.toISOString(),
                // Fin INCLUSE cote base.
                p_end_date: (rangeEnd ? inclusiveEnd(rangeEnd) : new Date()).toISOString(),
              }),
            'periodSummary',
          );
          const summary = data?.[0];
          if (summary) {
            stats.revenueToday = Number(summary.total_revenue);
            stats.avgTicketToday = Number(summary.avg_basket);
          } else {
            // Fonction des rapports reservee a la formule Pro: sur Starter, le
            // registre est lu page par page (PostgREST plafonne a 1000 lignes).
            const rows: LedgerEntry[] = [];
            let failed = false;
            for (let from = 0; ; from += LEDGER_PAGE) {
              const page = await safeQuery<LedgerEntry[]>(() => {
                const query = supabase
                  .from('payments')
                  .select('order_id, amount, status, created_at')
                  .eq('tenant_id', tenantId)
                  .gte('created_at', rangeStart.toISOString());
                return (rangeEnd ? query.lt('created_at', rangeEnd.toISOString()) : query)
                  .order('id')
                  .range(from, from + LEDGER_PAGE - 1);
              }, 'periodPayments');
              failed = !page.data;
              rows.push(...(page.data ?? []));
              if ((page.data?.length ?? 0) < LEDGER_PAGE) break;
            }
            stats.revenueToday = sumLedgerNet(rows);
            stats.avgTicketToday = averageLedgerTicket(rows);
            stats.revenueUnavailable = failed;
          }
        }
        return { stats, recentOrders, recentOrdersTotal: recentTotal };
      }

      if (yesterdayCount > 0) {
        stats.ordersTrend = Math.round(
          ((stats.ordersToday - yesterdayCount) / yesterdayCount) * 100,
        );
      }
      if (canViewRevenue && yesterdayRevenue > 0) {
        stats.revenueTrend = Math.round(
          ((stats.revenueToday - yesterdayRevenue) / yesterdayRevenue) * 100,
        );
      }
      const yesterdayTicket = averageLedgerTicket(yesterdayPayments);
      if (canViewRevenue && yesterdayTicket > 0) {
        stats.avgTicketTrend = Math.round(
          ((stats.avgTicketToday - yesterdayTicket) / yesterdayTicket) * 100,
        );
      }

      return {
        stats,
        recentOrders,
        recentOrdersTotal: recentTotal,
      };
    },
    enabled: !!tenantId,
    // Le serveur ne precharge que la periode "Aujourd'hui".
    initialData: range === 'today' ? initialData : undefined,
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}
