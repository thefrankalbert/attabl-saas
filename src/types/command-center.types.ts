export interface Tenant {
  id: string;
  slug: string;
  name: string;
  /** Statut MONTRE (essai expire = `frozen`, calcule cote serveur). */
  subscription_status: string | null;
  subscription_plan: string | null;
  is_active: boolean;
  suspended_at?: string | null;
  /** Devise du restaurant (XAF, XOF, EUR...). Absente = inconnue. */
  currency?: string | null;
  logo_url?: string | null;
  banner_url?: string | null;
  primary_color?: string | null;
  city?: string | null;
  establishment_type?: string | null;
  timezone?: string | null;
  service_day_start_hour?: number | null;
  /** Carte publique consultable (grace de fin d'essai comprise). */
  menu_open?: boolean;
}

export type ChartPeriod = '90d' | '30d' | '7d';

/** Ce qu'il faut d'un restaurant pour ranger ses encaissements par jour. */
export type ChartClock = Pick<Tenant, 'id' | 'timezone' | 'service_day_start_hour'>;

export interface ChartDataPoint {
  /** Jour de service, AAAA-MM-JJ. */
  date: string;
  surplace: number;
  emporter: number;
}

export interface RecentOrder {
  id: string;
  order_number: string;
  total: number;
  status: string;
  created_at: string;
  tenant_name: string;
  tenant_slug: string;
  /** Devise de la commande (son total est dans cette devise). */
  currency: string | null;
}

export interface LocationStat {
  tenant: Tenant;
  revenue: number;
  revenue_yesterday: number;
  orders: number;
  orders_yesterday: number;
  pending: number;
  /** Chiffres non charges: a afficher comme un tiret, jamais comme zero. */
  figures_unavailable?: boolean;
}

export interface CommandCenterTotals {
  revenue: number;
  revenue_yesterday: number;
  orders: number;
  orders_yesterday: number;
  /** Panier moyen; `null` sans vente payee. */
  basket: number | null;
  basket_yesterday: number | null;
  /** Au moins une vente depuis le debut de la journee d'hier. */
  had_activity: boolean;
}

export interface TenantAlert {
  id: string;
  kind: 'frozen' | 'expired' | 'offline' | 'late' | 'cancelled';
  tenantId: string;
  tenantName: string;
  href: string;
  /** Nombre de commandes en retard. */
  count?: number;
  orderNumber?: string;
  createdAt?: string;
}
