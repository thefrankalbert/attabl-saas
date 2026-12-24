import type {
  ChartClock,
  CommandCenterTotals,
  LocationStat,
  Tenant,
} from '@/types/command-center.types';
import { fromMinorUnits } from '@/lib/utils/money';
import { averageLedgerTicket, ledgerValue } from '@/lib/orders/revenue';
import { getServiceDayStart } from '@/lib/service-day';

/**
 * Calculs purs du pilotage multi-restaurants. Aucune fonction ne lit l'horloge:
 * l'appelant fournit `now`.
 */

export interface DerivableOrder {
  id: string;
  order_number: string | null;
  /** orders.total en unites MINEURES. */
  total: number | string | null;
  status: string | null;
  created_at: string;
  ready_at?: string | null;
  tenant_id: string;
  display_currency?: string | null;
}

/** Une ligne du registre `payments` (meme regle de chiffre d'affaires que le produit). */
export interface DerivablePayment {
  tenant_id: string;
  order_id?: string | null;
  /** Unites MINEURES (un remboursement est positif). */
  amount: number | string | null;
  status: string | null;
  created_at: string;
  display_currency?: string | null;
  service_type?: string | null;
}

/** Valeurs par defaut des colonnes `tenants.timezone` et `service_day_start_hour`. */
const DEFAULT_TZ = 'Africa/Douala';
const DEFAULT_START_HOUR = 6;
const HOUR_MS = 3_600_000;

function toAmount(value: number | string | null): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function toMajorAmount(order: Pick<DerivableOrder, 'total' | 'display_currency'>): number {
  return fromMinorUnits(toAmount(order.total), order.display_currency);
}

/** Montant signe d'une ligne du registre, en unites majeures. */
export function paymentMajorAmount(p: DerivablePayment): number {
  return fromMinorUnits(
    ledgerValue({ amount: toAmount(p.amount), status: p.status }),
    p.display_currency,
  );
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/**
 * La base accepte des noms de fuseau que le navigateur ne connait pas: un seul
 * restaurant mal regle faisait echouer les chiffres de tous les autres.
 */
function knownTimezone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

/** Fuseau et heure de bascule du restaurant. */
export function serviceClock(t: ChartClock): { tz: string; offsetMs: number } {
  return {
    tz: knownTimezone(t.timezone),
    offsetMs: (t.service_day_start_hour ?? DEFAULT_START_HOUR) * HOUR_MS,
  };
}

/** Debut de la plus ancienne journee de service demandee, tous restaurants. */
export function windowStart(tenants: ChartClock[], daysAgo: number, now: Date): Date {
  const starts = tenants.map((t) => {
    const { tz, offsetMs } = serviceClock(t);
    return getServiceDayStart(tz, offsetMs, daysAgo, now).getTime();
  });
  return new Date(starts.length > 0 ? Math.min(...starts) : now.getTime());
}

type Moment = 'today' | 'yesterday' | 'yesterday_later' | 'before';

/**
 * Ou tombe un instant pour ce restaurant: sa journee de service en cours, hier
 * AVANT la meme heure (comparable), hier apres cette heure, ou plus ancien.
 */
export function momentOf(t: Tenant, now: Date): (iso: string) => Moment {
  const { tz, offsetMs } = serviceClock(t);
  const today = getServiceDayStart(tz, offsetMs, 0, now).getTime();
  const yesterday = getServiceDayStart(tz, offsetMs, 1, now).getTime();
  const sameTime = yesterday + (now.getTime() - today);
  return (iso) => {
    const at = new Date(iso).getTime();
    if (at >= today) return 'today';
    if (at < yesterday) return 'before';
    return at <= sameTime ? 'yesterday' : 'yesterday_later';
  };
}

/** Acces admin coupe (le proxy renvoie alors vers l'abonnement). */
export function isLocked(t: Tenant): boolean {
  return t.subscription_status === 'frozen' || !t.is_active || !!t.suspended_at;
}

/** Carte publique consultable (regle storefront-access, calculee par le serveur). */
export function isMenuOpen(t: Tenant): boolean {
  return t.menu_open ?? !isLocked(t);
}

/**
 * Devise commune a des restaurants, ou `null`. Additionner des devises
 * differentes donnait une somme fausse (audit d'equipe du 2026-11-27).
 */
export function commonCurrency(tenants: Pick<Tenant, 'currency'>[]): string | null {
  const codes = new Set(tenants.map((t) => (t.currency || 'XAF').toUpperCase()));
  return codes.size === 1 ? [...codes][0] : null;
}

export interface Overview {
  locations: LocationStat[];
  totals: CommandCenterTotals;
  /**
   * Commandes lues pour les alertes: un retard commence hier reste un retard
   * apres la bascule de journee; les annulations sont celles d'aujourd'hui.
   */
  alertOrders: DerivableOrder[];
}

/** Repartit les lectures groupees par restaurant et par journee de service. */
export function buildOverview(
  tenants: Tenant[],
  orders: DerivableOrder[],
  payments: DerivablePayment[],
  now: Date,
): Overview {
  const rows = new Map<string, { at: (iso: string) => Moment; location: LocationStat }>();
  for (const tenant of tenants) {
    rows.set(tenant.id, {
      at: momentOf(tenant, now),
      location: {
        tenant,
        revenue: 0,
        revenue_yesterday: 0,
        orders: 0,
        orders_yesterday: 0,
        pending: 0,
      },
    });
  }

  let hadActivity = false;
  const alertOrders: DerivableOrder[] = [];
  for (const o of orders) {
    const row = rows.get(o.tenant_id);
    if (!row) continue;
    const moment = row.at(o.created_at);
    if (moment === 'before') continue;
    if (moment === 'today') alertOrders.push(o);
    if (o.status === 'cancelled') continue;
    if (moment !== 'today') alertOrders.push(o);
    // En attente: depuis hier aussi, sinon la commande disparait a la bascule.
    if (o.status === 'pending' || o.status === 'confirmed') row.location.pending += 1;
    hadActivity = true;
    if (moment === 'today') {
      row.location.orders += 1;
    } else if (moment === 'yesterday') {
      row.location.orders_yesterday += 1;
    }
  }

  const today: DerivablePayment[] = [];
  const yesterday: DerivablePayment[] = [];
  for (const p of payments) {
    const row = rows.get(p.tenant_id);
    if (!row) continue;
    const moment = row.at(p.created_at);
    if (moment === 'before') continue;
    hadActivity = true;
    if (moment === 'today') {
      today.push(p);
      row.location.revenue += paymentMajorAmount(p);
    } else if (moment === 'yesterday') {
      yesterday.push(p);
      row.location.revenue_yesterday += paymentMajorAmount(p);
    }
  }

  const locations = [...rows.values()]
    .map((r) => r.location)
    .toSorted((a, b) => {
      if (a.tenant.is_active !== b.tenant.is_active) return a.tenant.is_active ? -1 : 1;
      return b.revenue - a.revenue;
    });

  const currency = commonCurrency(tenants);
  const basket = (ledger: DerivablePayment[]): number | null => {
    const minor = averageLedgerTicket(
      ledger.map((p) => ({ amount: toAmount(p.amount), status: p.status, order_id: p.order_id })),
    );
    return currency && minor > 0 ? fromMinorUnits(minor, currency) : null;
  };
  const sum = (key: 'revenue' | 'revenue_yesterday' | 'orders' | 'orders_yesterday') =>
    locations.reduce((total, l) => total + l[key], 0);

  return {
    locations,
    alertOrders,
    totals: {
      revenue: sum('revenue'),
      revenue_yesterday: sum('revenue_yesterday'),
      orders: sum('orders'),
      orders_yesterday: sum('orders_yesterday'),
      basket: basket(today),
      basket_yesterday: basket(yesterday),
      had_activity: hadActivity,
    },
  };
}

/** Ecart en pourcentage; `null` sans base de comparaison (hier = 0). */
export function deltaPercent(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}
