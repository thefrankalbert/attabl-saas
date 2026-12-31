import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import type {
  AppliedPayment,
  AuditRow,
  KeptOpenRow,
  Movement,
} from '@/services/platform-dashboard.service';
import { mergeMovements } from '@/services/platform-dashboard.service';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

/** PostgREST coupe la en silence : au-dela, un total serait faux. */
const MAX_ROWS = 1000;
/** Les gestes du journal que `mergeMovements` sait raconter. */
const AUDIT_ACTIONS = ['suspend_tenant', 'unsuspend_tenant', 'restore_tenant'];
/** `mergeMovements` garde les 20 derniers : inutile d'en lire plus. */
const RECENT = 20;

/** Un paiement d'abonnement applique, saisi a la main ou venu d'Orange Money. */
export interface ClientPayment extends AppliedPayment {
  id: string;
  transaction_ref: string;
  period_start: string | null;
  period_end: string | null;
}

/** Ce que la base sait d'un restaurant, ligne a ligne. Les cartes sont chez Stripe. */
export interface ClientHistory {
  payments: ClientPayment[];
  audit: AuditRow[];
  keptOpen: KeptOpenRow[];
}

/** Date et montant vraiment recus, comme dans le tableau de bord. */
export const receivedAt = (p: AppliedPayment) => p.decided_at ?? p.created_at;
export const receivedAmount = (p: AppliedPayment) => Number(p.received_amount ?? p.amount);

/** Les 20 derniers mouvements d'un seul restaurant, avec les regles du tableau de bord. */
export const movementsOf = (tenant: PlatformTenantRow, h: ClientHistory): Movement[] =>
  mergeMovements([tenant], h.payments, h.audit, h.keptOpen);

/**
 * Client service_role : lecture de plateforme, derriere la garde super
 * administrateur. Une lecture ratee est une erreur, jamais une liste vide.
 */
export async function loadClientHistory(
  admin: SupabaseClient,
  tenantId: string,
): Promise<ClientHistory> {
  const [payments, audit, keptOpen] = await Promise.all([
    admin
      .from('subscription_mm_payments')
      .select(
        'id, tenant_id, operator, amount, received_amount, currency, payment_method, decided_at, created_at, transaction_ref, period_start, period_end',
      )
      .eq('tenant_id', tenantId)
      .eq('status', 'applied'),
    admin
      .from('platform_audit_log')
      .select('action, target_id, created_at, metadata')
      .eq('target_id', tenantId)
      .in('action', AUDIT_ACTIONS)
      .order('created_at', { ascending: false })
      .limit(RECENT),
    admin
      .from('subscription_payment_waits')
      .select('tenant_id, opened_at, until')
      .eq('tenant_id', tenantId)
      .order('opened_at', { ascending: false })
      .limit(RECENT),
  ]);
  const error = payments.error ?? audit.error ?? keptOpen.error;
  const rows = (payments.data ?? []) as ClientPayment[];
  if (error || rows.length >= MAX_ROWS) {
    throw new ServiceError('Historique illisible.', 'INTERNAL', error);
  }
  return {
    payments: rows.sort((a, b) => Date.parse(receivedAt(b)) - Date.parse(receivedAt(a))),
    audit: (audit.data ?? []) as AuditRow[],
    keptOpen: (keptOpen.data ?? []) as KeptOpenRow[],
  };
}
