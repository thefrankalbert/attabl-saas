import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { ORDER_COLUMNS, type PaymentOrderRow, type PaymentTender } from './payment.types';

/**
 * Ledger reads for the payment service: tenant-scoped reads of the order and
 * its tenders. Every write goes through a database function (record_tender,
 * record_refund, cancel_comp), which also recomputes the payment status.
 */

export async function fetchOrder(
  supabase: SupabaseClient,
  orderId: string,
  tenantId: string,
): Promise<PaymentOrderRow> {
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_COLUMNS)
    .eq('id', orderId)
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (error) {
    throw new ServiceError('Erreur lors du chargement de la commande', 'INTERNAL', error);
  }
  if (!data) {
    throw new ServiceError('Commande introuvable', 'NOT_FOUND');
  }
  return data as PaymentOrderRow;
}

export async function fetchTenders(
  supabase: SupabaseClient,
  orderId: string,
  tenantId: string,
): Promise<PaymentTender[]> {
  const { data, error } = await supabase
    .from('payments')
    .select(
      'id, amount, method, status, reference, cash_tendered, client_request_id, created_by, created_at',
    )
    .eq('tenant_id', tenantId)
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new ServiceError('Erreur lors du chargement des paiements', 'INTERNAL', error);
  }

  return (data ?? []).map((row) => {
    const r = row as {
      id: string;
      amount: number | string;
      method: string;
      status: string;
      reference: string | null;
      cash_tendered: number | string | null;
      client_request_id: string | null;
      created_by: string | null;
      created_at: string;
    };
    return {
      id: r.id,
      amount: Number(r.amount || 0),
      method: r.method,
      status: r.status === 'refunded' ? 'refunded' : 'completed',
      reference: r.reference ?? null,
      cashTendered: r.cash_tendered == null ? null : Number(r.cash_tendered),
      clientRequestId: r.client_request_id ?? null,
      createdBy: r.created_by,
      createdAt: r.created_at,
    };
  });
}
