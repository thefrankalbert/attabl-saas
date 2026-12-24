import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import type { DerivableOrder, DerivablePayment } from '@/app/admin/tenants/command-center.derive';

/**
 * Lectures du Command Center (vue multi-restaurants).
 *
 * Deux appelants, un seul code:
 *  - le super administrateur, par la route /api/admin/command-center, avec le
 *    client service_role APRES requireSuperAdmin(): la RLS de `orders` ne lui
 *    ouvre que les restaurants dont il est membre (1 sur 9 mesure en
 *    production), ses chiffres etaient donc faux (revue L017, A19);
 *  - le proprietaire de plusieurs restaurants, depuis le navigateur, avec son
 *    client RLS (il ne voit que ses restaurants, ce qui est voulu).
 *
 * Le chiffre d'affaires vient du registre `payments` (meme regle que
 * src/lib/orders/revenue.ts, revue L016 A18). Chaque requete est bornee aux
 * restaurants demandes (`tenant_id IN (...)`).
 */

/** Taille d'une page PostgREST (plafond par defaut de l'API). */
const PAGE_SIZE = 1000;
/**
 * Plafond de pages lues pour une fenetre. ponytail: 50 000 lignes suffisent
 * pour la plateforme actuelle; au-dela, passer a une agregation SQL.
 */
const MAX_PAGES = 50;
import { bucketChart, chartStart } from '@/app/admin/tenants/command-center.chart';
import type { ChartClock, ChartDataPoint, ChartPeriod } from '@/types/command-center.types';

interface RecentOrderRow extends DerivableOrder {
  tenants: { name: string; slug: string } | null;
}

export interface CommandCenterOverview {
  orders: DerivableOrder[];
  payments: DerivablePayment[];
  recentOrders: RecentOrderRow[];
  /** Plafond de pages atteint: les chiffres sont incomplets. */
  truncated: boolean;
}

export interface CommandCenterChart {
  /** Un point par jour: la reponse reste petite quel que soit le volume. */
  data: ChartDataPoint[];
  truncated: boolean;
}

interface PaymentRow {
  tenant_id: string;
  order_id: string | null;
  amount: number | string | null;
  status: string | null;
  created_at: string;
  orders: { display_currency: string | null; service_type: string | null } | null;
}

type PageResult<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Lit toutes les pages d'une requete (la reponse PostgREST est plafonnee). */
async function readAllPages<T>(
  page: (from: number, to: number) => PageResult<T>,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const from = i * PAGE_SIZE;
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new ServiceError('Erreur lors du chargement des chiffres', 'INTERNAL', error);
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return { rows, truncated: false };
  }
  logger.warn('command-center: plafond de pages atteint, chiffres tronques', {
    maxRows: MAX_PAGES * PAGE_SIZE,
  });
  return { rows, truncated: true };
}

function toPayment(row: PaymentRow): DerivablePayment {
  return {
    tenant_id: row.tenant_id,
    order_id: row.order_id,
    amount: row.amount,
    status: row.status,
    created_at: row.created_at,
    display_currency: row.orders?.display_currency ?? null,
    service_type: row.orders?.service_type ?? null,
  };
}

/**
 * Tri du plus recent au plus ancien (si le plafond coupe, ce sont les vieux
 * jours qui manquent), puis par `id`: sans lui, deux lignes de meme date a la
 * jonction de deux pages pouvaient etre sautees ou comptees deux fois.
 */
export function createCommandCenterService(supabase: SupabaseClient) {
  async function payments(tenantIds: string[], fromIso: string) {
    const { rows, truncated } = await readAllPages<PaymentRow>(
      (from, to) =>
        supabase
          .from('payments')
          .select(
            'tenant_id, order_id, amount, status, created_at, orders(display_currency, service_type)',
          )
          .in('tenant_id', tenantIds)
          .gte('created_at', fromIso)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to) as unknown as PageResult<PaymentRow>,
    );
    return { rows: rows.map(toPayment), truncated };
  }

  function orders(tenantIds: string[], fromIso: string) {
    return readAllPages<DerivableOrder>(
      (from, to) =>
        supabase
          .from('orders')
          .select(
            'id, order_number, total, status, created_at, ready_at, tenant_id, display_currency',
          )
          .in('tenant_id', tenantIds)
          .gte('created_at', fromIso)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to) as unknown as PageResult<DerivableOrder>,
    );
  }

  return {
    async loadOverview(tenantIds: string[], startIso: string): Promise<CommandCenterOverview> {
      if (tenantIds.length === 0) {
        return { orders: [], payments: [], recentOrders: [], truncated: false };
      }
      const [orderRows, paymentRows, recent] = await Promise.all([
        orders(tenantIds, startIso),
        payments(tenantIds, startIso),
        supabase
          .from('orders')
          .select(
            'id, order_number, total, status, created_at, tenant_id, display_currency, tenants(name, slug)',
          )
          .in('tenant_id', tenantIds)
          .order('created_at', { ascending: false })
          .limit(8),
      ]);
      if (recent.error) {
        throw new ServiceError('Erreur lors du chargement des chiffres', 'INTERNAL', recent.error);
      }
      return {
        orders: orderRows.rows,
        payments: paymentRows.rows,
        recentOrders: (recent.data ?? []) as unknown as RecentOrderRow[],
        truncated: orderRows.truncated || paymentRows.truncated,
      };
    },

    async loadChart(
      tenants: ChartClock[],
      period: ChartPeriod,
      now: Date = new Date(),
    ): Promise<CommandCenterChart> {
      if (tenants.length === 0) return { data: [], truncated: false };
      const { rows, truncated } = await payments(
        tenants.map((t) => t.id),
        chartStart(tenants, period, now).toISOString(),
      );
      return { data: bucketChart(rows, tenants, period, now), truncated };
    },

    /** Fuseau et heure de bascule, pour la route du super administrateur. */
    async loadClocks(tenantIds: string[]): Promise<ChartClock[]> {
      const { data, error } = await supabase
        .from('tenants')
        .select('id, timezone, service_day_start_hour')
        .in('id', tenantIds);
      if (error) {
        throw new ServiceError('Erreur lors du chargement des chiffres', 'INTERNAL', error);
      }
      return (data ?? []) as ChartClock[];
    },
  };
}
