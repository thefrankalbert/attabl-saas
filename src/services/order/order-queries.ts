import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '../errors';
import type { TenantValidationResult } from './order-types';
import {
  buildTableBill,
  type TableBill,
  type TableOrderRow,
  type TableTenderRow,
} from './table-bill';
import { TENANT_LOCK_COLUMNS, tenantLockReason } from '@/lib/billing/tenant-lock';

export function createQueryMethods(supabase: SupabaseClient) {
  return {
    /**
     * Validates that a tenant exists and is active.
     * Also returns tenant config (currency, tax, subscription) to avoid a second round-trip.
     * Throws ServiceError if not found or inactive.
     */
    async validateTenant(slug: string): Promise<TenantValidationResult> {
      const { data: tenant, error: tenantError } = await supabase
        .from('tenants')
        .select(
          `id, ${TENANT_LOCK_COLUMNS}, currency, tax_rate, service_charge_rate, enable_tax, enable_service_charge, subscription_plan, qr_orders_require_validation, takeaway_orders_direct_to_kitchen`,
        )
        .eq('slug', slug)
        // Soft-deleted tenants accept no orders, independently of is_active.
        .is('deleted_at', null)
        .single();

      if (tenantError || !tenant) {
        throw new ServiceError('Restaurant non trouvé', 'NOT_FOUND');
      }

      // La regle de coupure vit dans lib/billing/tenant-lock: elle etait ecrite
      // quatre fois, et la caisse n'en portait aucune. Les commentaires qui
      // expliquent CHAQUE verrou (CTR7-1, F6) y ont demenage avec elle.
      const lockReason = tenantLockReason(tenant);
      if (lockReason) {
        throw new ServiceError(
          'Ce restaurant est temporairement indisponible',
          // Codes HTTP preserves a l'identique: is_active -> 400, les deux
          // autres -> 403. Les changer casserait des appelants.
          lockReason === 'inactive' ? 'VALIDATION' : 'UNAUTHORIZED',
        );
      }

      return {
        id: tenant.id,
        currency: tenant.currency ?? null,
        tax_rate: tenant.tax_rate ?? null,
        service_charge_rate: tenant.service_charge_rate ?? null,
        enable_tax: tenant.enable_tax ?? null,
        enable_service_charge: tenant.enable_service_charge ?? null,
        subscription_plan: tenant.subscription_plan ?? null,
        subscription_status: tenant.subscription_status ?? null,
        trial_ends_at: tenant.trial_ends_at ?? null,
        qr_orders_require_validation: tenant.qr_orders_require_validation === true,
        takeaway_orders_direct_to_kitchen: tenant.takeaway_orders_direct_to_kitchen === true,
      };
    },

    /**
     * List orders in 'ready' status created in the last 24 hours for a tenant.
     * Used by the ServiceManager dashboard.
     *
     * Audit B69: the window used to start at midnight (server clock, UTC on
     * Vercel). An order ready at 23:50 vanished from "a servir" at 00:00 while
     * still waiting on the pass. A sliding 24 h window keeps it; anything older
     * is a forgotten order, not a dish to serve.
     */
    async listReadyOrdersToday(tenantId: string): Promise<unknown[]> {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      // The ready-to-serve cards read `order.items[].name` (OrderItem). Selecting
      // the raw relation (`order_items`, column `item_name`) left both undefined:
      // every card showed "0 article" and no dish (measured 2026-11-14).
      const { data, error } = await supabase
        .from('orders')
        .select('*, items:order_items(id, quantity, name:item_name)')
        .eq('tenant_id', tenantId)
        .eq('status', 'ready')
        .gte('created_at', since.toISOString())
        .order('created_at', { ascending: true });
      if (error) {
        throw new ServiceError('Erreur chargement commandes pretes', 'INTERNAL', error);
      }
      return (data as unknown[]) || [];
    },

    /**
     * Open bill of a table: every order of its open visit that is still to be
     * paid (served or not) or still to be served. Used by the Service floor
     * panel. Amounts come from the recorded totals and the payments ledger.
     */
    async getTableBill(
      tenantId: string,
      table: { table_number: string; display_name?: string | null },
      signal?: AbortSignal,
    ): Promise<TableBill> {
      const fail = (error: unknown) =>
        new ServiceError("Erreur chargement de l'addition de la table", 'INTERNAL', error);
      const bounded = <T extends { abortSignal(s: AbortSignal): T }>(query: T): T =>
        signal ? query.abortSignal(signal) : query;

      // Older sessions carry the display name (same lookup as releaseTableSession).
      const keys = [
        ...new Set([table.table_number, table.display_name].filter((k): k is string => !!k)),
      ];
      const { data: sessions, error: sessionsError } = await bounded(
        supabase
          .from('table_sessions')
          .select('id')
          .eq('tenant_id', tenantId)
          .in('table_number', keys)
          .eq('status', 'open'),
      );
      if (sessionsError) throw fail(sessionsError);
      const sessionIds = ((sessions ?? []) as { id: string }[]).map((s) => s.id);
      if (sessionIds.length === 0) return buildTableBill([], []);

      const { data, error } = await bounded(
        supabase
          .from('orders')
          .select(
            'id, order_number, created_at, service_type, status, awaiting_validation, payment_status, total, tip_amount, order_items(id, item_name, quantity, modifiers, customer_notes)',
          )
          .eq('tenant_id', tenantId)
          .in('session_id', sessionIds)
          .neq('status', 'cancelled'),
      );
      if (error) throw fail(error);
      const rows = (data ?? []) as TableOrderRow[];

      const partialIds = rows.filter((r) => r.payment_status === 'partial').map((r) => r.id);
      if (partialIds.length === 0) return buildTableBill(rows, []);
      const { data: tenders, error: tendersError } = await bounded(
        supabase
          .from('payments')
          .select('order_id, amount, status')
          .eq('tenant_id', tenantId)
          .in('order_id', partialIds),
      );
      if (tendersError) throw fail(tendersError);
      return buildTableBill(rows, (tenders ?? []) as TableTenderRow[]);
    },
  };
}
