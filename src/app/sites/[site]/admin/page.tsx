import { createClient } from '@/lib/supabase/server';
import { getTenant } from '@/lib/cache';
import { getTenantDayStart, resolveTenantTimezone } from '@/lib/timezones';
import { fetchRestaurantDayStart, getServiceDayStart, serviceDayOffsetMs } from '@/lib/service-day';
import { kitchenActiveSince } from '@/lib/kitchen/fetch-kitchen-orders';
import { requireAdminMember } from '@/lib/auth/require-admin-permission';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { meetsRequirement, toPermissionMap, type PosteOverrides } from '@/lib/permissions';
import { canGrantPostes } from '@/lib/auth/poste-authority';
import { estEquipeSolo, postesDeDepart } from '@/lib/postes-de-depart';
import { teamSizeSchema } from '@/lib/validations/establishment.schema';
import { parseEstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import { dashboardCounter, moneyReadLevel } from '@/lib/auth/money-read-level';
import { canAccessFeature } from '@/lib/plans/features';
import DashboardClient from '@/components/admin/DashboardClient';
import ReprintQrBanner from '@/components/admin/ReprintQrBanner';
import type { FirstStepsState } from '@/components/admin/dashboard/FirstStepsChecklist';
import type { Order, DashboardStats } from '@/types/admin.types';
import type { StaffPoste } from '@/types/permission.types';
import type { DashboardChannelSeries } from '@/types/dashboard.types';
import TenantNotFound from '@/components/admin/TenantNotFound';
import { logger } from '@/lib/logger';
import { averageLedgerTicket, sumLedgerNet } from '@/lib/orders/revenue';
import { buildChannelBuckets, fetchChartPayments } from '@/lib/dashboard/channel-buckets';
import { adminPageMetadata } from '@/lib/admin-page-metadata';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';

export async function generateMetadata() {
  return adminPageMetadata('sidebar', 'navDashboard');
}

export const dynamic = 'force-dynamic';

/** Lignes de la liste des commandes du jour sur le tableau de bord. */
const RECENT_ORDERS_LIMIT = 200;

export default async function AdminDashboard({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params;
  const { levels } = await requireAdminMember(site);
  const tenantSlug = await resolvePageTenantSlug(site);

  const tenant = await getTenant(tenantSlug);
  if (!tenant) {
    return <TenantNotFound />;
  }

  const supabase = await createClient();

  // Get current user for greeting. The admin_users name lookup is folded into the
  // dashboard Promise.all below (it only needs authUser.id) instead of blocking it.
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  // Metadata fallback set up front so a dashboard-batch failure still greets the user.
  let userName = authUser?.user_metadata?.full_name as string | undefined;

  let initialStats: DashboardStats = {
    ordersToday: 0,
    revenueToday: 0,
    avgTicketToday: 0,
    activeItems: 0,
    activeCards: 0,
  };
  let initialRecentOrders: Order[] = [];
  let initialRecentOrdersTotal = 0;
  let initialChannelBuckets: DashboardChannelSeries = { week: [], month: [], quarter: [] };
  let activeTablesTotal = 0;
  let activeTablesUsed = 0;

  // Lot 2 des roles : le niveau de lecture de l'argent decide quelles requetes
  // partent (voir money-read-level.ts). L1 : tout. L1c (poste de caisse) : la
  // journee de SERVICE, borne lue en base, sans comparaison avec la veille.
  // L2 : `get_my_sales`. L3 : le nombre de tickets des vues de cuisine. Sans
  // L1 ni L1c, aucune lecture de `orders`, `payments` ni `table_sessions`.
  const level = moneyReadLevel(levels);
  const canSeeRevenue = level === 'L1';
  const readsOrders = level === 'L1' || level === 'L1c';
  const counter = readsOrders ? 'none' : dashboardCounter(levels);
  const nothing = Promise.resolve({ data: [] as never[], count: 0 });

  try {
    // Journee de caisse = journee DU RESTAURANT (audit R-02), pas minuit du
    // serveur (UTC) ni de l'appareil de la personne connectee.
    // "Aujourd'hui" = la journee de SERVICE du restaurant, pour tous les postes
    // (lot 2, decision 7) : la meme que l'ecran cuisine, la caisse et "Mes
    // ventes". Sans reponse de la base, minuit du restaurant.
    const timezone = resolveTenantTimezone(tenant);
    // Lue seulement par qui s'en sert : la caisse a sa propre borne (ci-dessous),
    // la cuisine compte sur 24 heures glissantes.
    const usesServiceDay = level === 'L1' || counter === 'own';
    let today =
      (usesServiceDay ? await fetchRestaurantDayStart(supabase, tenant.id) : null) ??
      getTenantDayStart(tenant);
    // Meme bascule pour la veille et pour les 90 barres du graphique : chaque
    // barre est une journee de service, comme le total du jour.
    const dayOffsetMs = serviceDayOffsetMs(today, timezone);
    const yesterday = getServiceDayStart(timezone, dayOffsetMs, 1);
    const ninetyDaysAgo = getServiceDayStart(timezone, dayOffsetMs, 89);
    if (level === 'L1c') {
      // L'ecran et la base parlent de la meme journee (decision 7). Ce filtre
      // de date explicite sert aussi l'index de la politique de caisse.
      const { data: serviceDayStart } = await supabase.rpc('get_service_day_start', {
        p_tenant_id: tenant.id,
      });
      if (typeof serviceDayStart === 'string') today = new Date(serviceDayStart);
    }

    const [
      ordersRes,
      itemsCountRes,
      venuesCountRes,
      recentOrdersRes,
      yesterdayRes,
      tablesRes,
      openSessionsRes,
      adminUserRes,
      todayPaymentsRes,
      yesterdayPaymentsRes,
      quarterPaymentsRes,
      ownCountRes,
    ] = await Promise.all([
      // Today's orders (stats)
      readsOrders
        ? supabase
            .from('orders')
            .select('id, status, payment_status, created_at')
            .eq('tenant_id', tenant.id)
            .gte('created_at', today.toISOString())
        : nothing,

      // Active items count
      supabase
        .from('menu_items')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_available', true),

      // Active venues count
      supabase
        .from('venues')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true),

      // Commandes du jour du restaurant (periode "Aujourd'hui" du selecteur;
      // les autres periodes sont lues par le client, voir useDashboardStats).
      readsOrders
        ? supabase
            .from('orders')
            .select(
              `id, order_number, table_number, status, total, tip_amount, created_at, ready_at, service_type, payment_status,
           order_items(id, quantity, price_at_order, menu_items(name))`,
              { count: 'exact' },
            )
            .eq('tenant_id', tenant.id)
            .gte('created_at', today.toISOString())
            .order('created_at', { ascending: false })
            .limit(RECENT_ORDERS_LIMIT)
        : nothing,

      // Yesterday for delta. Poste de caisse : la veille n'est lisible qu'en
      // partie, la comparaison serait fausse ; elle n'est pas demandee.
      canSeeRevenue
        ? supabase
            .from('orders')
            .select('id, status, payment_status')
            .eq('tenant_id', tenant.id)
            .gte('created_at', yesterday.toISOString())
            .lt('created_at', today.toISOString())
        : nothing,

      // Active tables total. The `tables` table has no `status` column
      // (occupancy is derived, see components/admin/service/service-status.ts),
      // so total = count of active tables...
      supabase
        .from('tables')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true),

      // ...and occupied = tables with an open service session (the canonical
      // "table is busy until fully settled" marker from the payment refonte).
      // La salle (L2) garde l'occupation : ni montant ni identifiant de commande.
      level === 'L3' || level === 'L4'
        ? nothing
        : supabase
            .from('table_sessions')
            .select('table_number')
            .eq('tenant_id', tenant.id)
            .eq('status', 'open'),

      // Current user's display name for the greeting - folded into the batch
      // (only needs authUser.id). .single() resolves with {data,error}, so a
      // missing row never rejects the Promise.all.
      authUser
        ? supabase
            .from('admin_users')
            .select('full_name')
            .eq('user_id', authUser.id)
            .eq('tenant_id', tenant.id)
            .single()
        : Promise.resolve({ data: null as { full_name: string | null } | null }),

      // Money received (payments ledger, owner decision C-041): today,
      // yesterday, and the 90-day window for the charts. Lu seulement par qui
      // voit le chiffre : il n'est affiche a personne d'autre.
      canSeeRevenue
        ? supabase
            .from('payments')
            .select('order_id, amount, status, created_at')
            .eq('tenant_id', tenant.id)
            .gte('created_at', today.toISOString())
        : nothing,
      canSeeRevenue
        ? supabase
            .from('payments')
            .select('order_id, amount, status, created_at')
            .eq('tenant_id', tenant.id)
            .gte('created_at', yesterday.toISOString())
            .lt('created_at', today.toISOString())
        : nothing,
      canSeeRevenue
        ? fetchChartPayments(supabase, tenant.id, ninetyDaysAgo.toISOString())
        : Promise.resolve({ data: [] }),

      // Compteur de qui ne lit pas les commandes du restaurant : ses commandes
      // du jour (`get_my_sales`) ou les tickets a preparer (vue cuisine, memes
      // 24 heures glissantes que l'ecran cuisine). Voir dashboardCounter.
      counter === 'own'
        ? supabase
            .rpc('get_my_sales', {
              p_tenant_id: tenant.id,
              p_start: today.toISOString(),
              p_end: new Date().toISOString(),
            })
            .then((res) => {
              const rows = (res.data ?? []) as { nature: string; nombre: number }[];
              return { count: Number(rows.find((r) => r.nature === 'commandes')?.nombre) || 0 };
            })
        : counter === 'kitchen'
          ? supabase
              .from('kitchen_orders')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', tenant.id)
              .in('status', ['pending', 'preparing', 'ready'])
              .gte('created_at', kitchenActiveSince())
          : Promise.resolve({ count: 0 }),
    ]);

    userName = adminUserRes.data?.full_name || userName;

    // --- Today stats -------------------------------------
    const ordersData = ordersRes.data || [];
    const todayPayments = todayPaymentsRes.data || [];
    initialStats = {
      ordersToday: readsOrders ? ordersData.length : ownCountRes.count || 0,
      // Revenue = money received today (payments ledger, shared with the RPCs).
      revenueToday: sumLedgerNet(todayPayments),
      avgTicketToday: averageLedgerTicket(todayPayments),
      activeItems: itemsCountRes.count || 0,
      activeCards: venuesCountRes.count || 0,
    };

    // --- Trend -------------------------------------------
    const yesterdayOrders = yesterdayRes.data || [];
    const yesterdayPayments = yesterdayPaymentsRes.data || [];
    const yesterdayRevenue = sumLedgerNet(yesterdayPayments);
    const yesterdayCount = yesterdayOrders.length;
    if (yesterdayCount > 0) {
      initialStats.ordersTrend = Math.round(
        ((initialStats.ordersToday - yesterdayCount) / yesterdayCount) * 100,
      );
    }
    if (yesterdayRevenue > 0) {
      initialStats.revenueTrend = Math.round(
        ((initialStats.revenueToday - yesterdayRevenue) / yesterdayRevenue) * 100,
      );
    }
    const yesterdayTicket = averageLedgerTicket(yesterdayPayments);
    if (yesterdayTicket > 0) {
      initialStats.avgTicketTrend = Math.round(
        ((initialStats.avgTicketToday - yesterdayTicket) / yesterdayTicket) * 100,
      );
    }

    // --- Chart buckets (90 jours du restaurant) ----------
    const quarterPayments = quarterPaymentsRes.data;
    const dayStarts = Array.from({ length: 90 }, (_, i) =>
      getServiceDayStart(timezone, dayOffsetMs, 89 - i),
    );
    const channelBuckets90 = buildChannelBuckets(quarterPayments, dayStarts, timezone, dayOffsetMs);
    initialChannelBuckets = {
      week: channelBuckets90.slice(-7),
      month: channelBuckets90.slice(-30),
      quarter: channelBuckets90,
    };

    // --- Recent orders ----------------------------------
    initialRecentOrdersTotal = recentOrdersRes.count ?? (recentOrdersRes.data || []).length;
    initialRecentOrders = (recentOrdersRes.data || []).map((order: Record<string, unknown>) => ({
      id: order.id as string,
      tenant_id: tenant.id,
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
          name: ((item.menu_items as Record<string, unknown>)?.name as string) || 'Item inconnu',
          quantity: item.quantity as number,
          price: item.price_at_order as number,
        }),
      ),
    }));

    // --- Tables ----------------------------------------
    activeTablesTotal = tablesRes.count ?? 0;
    const openSessions = (openSessionsRes.data || []) as Array<{ table_number: string | null }>;
    // Distinct tables with an open session (guard against >1 row per table).
    const occupied = new Set(
      openSessions.map((s) => s.table_number).filter((n): n is string => Boolean(n)),
    ).size;
    activeTablesUsed = Math.min(occupied, activeTablesTotal);
  } catch (err) {
    // logger signature: (message, error, context)
    logger.error(
      'Admin dashboard server fetch failed',
      err instanceof Error ? err : new Error(String(err)),
      { tenantId: tenant.id },
    );
    // Fallback with empty data (already initialized above)
  }

  // RBAC: revenue/financial widgets are restricted to roles with `reports.money`
  // (owner and manager by default). The dashboard stays reachable for every role, but
  // cashier/chef/waiter must not see revenue, so blank the financial fields
  // server-side (never ship the data in props/HTML). `canSeeRevenue` est lu
  // AVANT les requetes: le graphique de 90 jours n'est meme pas charge sans.
  if (!canSeeRevenue) {
    initialStats = {
      ...initialStats,
      revenueToday: 0,
      revenueTrend: undefined,
      avgTicketToday: 0,
      avgTicketTrend: undefined,
    };
    initialChannelBuckets = { week: [], month: [], quarter: [] };
  }

  // D5: restaurant existant au moment de la migration (avec des tables) ET au
  // moins une table active aujourd'hui. Un nouveau restaurant n'a pas de QR a
  // reimprimer.
  const { data: reprintRow } = await supabase
    .from('tenants')
    .select('qr_reimpression_requise')
    .eq('id', tenant.id)
    .maybeSingle();
  const showReprintQr = reprintRow?.qr_reimpression_requise === true && activeTablesTotal > 0;

  // "Premiers pas": trois tests d'existence, lus seulement par qui voit tout (L1,
  // sans quoi la RLS donnerait des faux "pas encore"). Une etape n'est montree
  // (valeur non nulle) que si le membre peut en ouvrir le lien ET agir dessus.
  // Un echec masque simplement le bloc.
  let firstSteps: FirstStepsState | undefined;
  let teamPostes: StaffPoste[] = [];
  if (canSeeRevenue) {
    const showTeam =
      meetsRequirement(levels, 'team.manage') && canOpenAdminSubPath('/users', levels);
    const showSale = meetsRequirement(levels, 'orders.pay') && canOpenAdminSubPath('/pos', levels);
    try {
      const [teamRes, paidRes, profilRes, posteRes] = await Promise.all([
        // Un autre membre actif que le proprietaire (un seul proprietaire vivant).
        showTeam
          ? supabase
              .from('admin_users')
              .select('id')
              .eq('tenant_id', tenant.id)
              .eq('is_active', true)
              .is('deleted_at', null)
              .not('postes', 'cs', '{owner}')
              .limit(1)
          : Promise.resolve({ data: [], error: null }),
        showSale
          ? supabase
              .from('orders')
              .select('id')
              .eq('tenant_id', tenant.id)
              .eq('payment_status', 'paid')
              .limit(1)
          : Promise.resolve({ data: [], error: null }),
        // Taille de l'equipe et details : proposent des postes de depart, et
        // retirent l'etape "equipe" a qui gere seul.
        showTeam
          ? supabase
              .from('tenants')
              .select('establishment_type, taille_equipe, establishment_details')
              .eq('id', tenant.id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        // Reglages par poste du restaurant : l'aide ne cite que les postes que
        // la personne peut donner (meme regle que l'ecran Equipe).
        showTeam
          ? supabase
              .from('poste_permissions')
              .select('poste, permissions')
              .eq('tenant_id', tenant.id)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (teamRes.error) {
        logger.warn('Admin dashboard: lecture des membres impossible', {
          tenantId: tenant.id,
          error: teamRes.error.message,
        });
      }
      if (paidRes.error) {
        logger.warn('Admin dashboard: lecture des commandes payees impossible', {
          tenantId: tenant.id,
          error: paidRes.error.message,
        });
      }
      if (profilRes.error) {
        logger.warn('Admin dashboard: profil du restaurant illisible', {
          tenantId: tenant.id,
          error: profilRes.error.message,
        });
      }
      if (posteRes.error) {
        logger.warn('Admin dashboard: reglages par poste illisibles', {
          tenantId: tenant.id,
          error: posteRes.error.message,
        });
      }
      if (!teamRes.error && !paidRes.error && !profilRes.error && !posteRes.error) {
        const taille = teamSizeSchema.safeParse(profilRes.data?.taille_equipe).data ?? null;
        const posteOverrides: PosteOverrides = {};
        for (const row of posteRes.data ?? []) {
          const map = toPermissionMap(row.permissions);
          if (map) posteOverrides[row.poste as StaffPoste] = map;
        }
        const typeEtablissement = profilRes.data?.establishment_type ?? tenant.establishment_type;
        teamPostes = postesDeDepart(
          typeEtablissement,
          taille,
          parseEstablishmentDetails(profilRes.data?.establishment_details),
        ).filter((poste) => canGrantPostes(levels, [poste], posteOverrides));
        firstSteps = {
          // Marqueur pose par /api/orders a la premiere commande d'un client.
          // Une cuisine sans salle n'a pas de table : pas d'etape QR de table.
          qr:
            typeEtablissement === 'dark_kitchen'
              ? null
              : Boolean(tenant.activation_events?.first_guest_order),
          team: showTeam && !estEquipeSolo(taille) ? (teamRes.data?.length ?? 0) > 0 : null,
          sale: showSale ? (paidRes.data?.length ?? 0) > 0 : null,
        };
      }
    } catch (err) {
      logger.warn('Admin dashboard first steps read failed', { tenantId: tenant.id, err });
    }
  }

  return (
    <div className="flex-1 min-h-0">
      {/* D5: les QR imprimes avant la signature ne permettent plus de manger sur place.
          Seulement pour un restaurant qui existait avant ce lot et a des tables. */}
      {showReprintQr && <ReprintQrBanner tenantSlug={tenant.slug} />}
      <DashboardClient
        tenantId={tenant.id}
        tenantSlug={tenant.slug}
        tenantName={tenant.name}
        userName={userName}
        initialStats={initialStats}
        initialRecentOrders={initialRecentOrders}
        initialRecentOrdersTotal={initialRecentOrdersTotal}
        initialChannelBuckets={initialChannelBuckets}
        initialActiveTables={{ used: activeTablesUsed, total: activeTablesTotal }}
        currency={tenant.currency}
        timeZone={resolveTenantTimezone(tenant)}
        establishmentType={tenant.establishment_type ?? 'restaurant'}
        firstSteps={firstSteps}
        firstStepsTeamPostes={teamPostes}
        // Verrou des syntheses (categories, plats): le plan, lu ici, jamais une erreur de la base.
        reportsAvailable={canAccessFeature(
          'canAccessReports',
          tenant.subscription_plan,
          tenant.subscription_status,
          tenant.trial_ends_at,
        )}
      />
    </div>
  );
}
