import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/services/errors';
import { isBalanceKeyConfigured } from '@/lib/billing/orange-money/balance-cipher';

/**
 * Lecture de la console plateforme : les paiements d'abonnement Orange Money
 * que le rapprochement automatique n'a pas regles, et l'etat du telephone.
 * Client service_role (console du super administrateur).
 */

/** Au-dela, une declaration sans SMS est signalee "en retard" (alerte). */
export const SMS_LATE_MS = 2 * 3600 * 1000;

/** Une declaration plus vieille qu'une semaine n'est plus montree au restaurant. */
export function recentDeclarationCutoff(now: Date = new Date()): string {
  return new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
}

export interface MobileMoneyReviewItem {
  id: string;
  restaurant: string;
  plan: string;
  billingInterval: string;
  expected: number;
  received: number | null;
  transactionRef: string;
  payerMsisdn: string;
  /** Numero du payeur lu dans le SMS rattache (pour juger un payeur different). */
  smsPayerMsisdn: string | null;
  status: 'pending' | 'needs_review';
  /** Code de raison : sms_attendu, sms_en_retard, montant_insuffisant, ... */
  reason: string;
  /** Cause du gel du restaurant, s'il est gele (dispute, refund, ...). */
  freezeReason: string | null;
  /** Un SMS est rattache : sans lui, confirmer exige une raison. */
  hasSms: boolean;
  createdAt: string;
}

export interface MobileMoneyOrphanSms {
  transactionRef: string;
  amount: number;
  payerMsisdn: string | null;
  receivedAt: string;
  /** Solde verifie : sinon peut-etre un faux SMS, jamais compte comme argent recu. */
  balanceVerified: boolean;
  /** Un autre SMS au contenu different a ete recu pour ce numero (l'un est faux). */
  conflict: boolean;
}

export interface MobileMoneyReview {
  items: MobileMoneyReviewItem[];
  devices: {
    deviceId: string;
    lastPingAt: string | null;
    lastSmsAt: string | null;
    /** Une reference de solde existe (sinon tout paiement part en console). */
    balanceSet: boolean;
  }[];
  /** SMS recus sur 30 jours rattaches a aucune declaration (envois en plusieurs fois). */
  orphanSms: MobileMoneyOrphanSms[];
  autoConfirmed30d: number;
  /** Cle de chiffrement du solde posee : sans elle, rien ne se verifie seul. */
  balanceKeyConfigured: boolean;
}

interface PaymentRow {
  id: string;
  plan: string;
  billing_interval: string;
  amount: number;
  received_amount: number | null;
  transaction_ref: string;
  payer_msisdn: string;
  sms_id: string | null;
  sms: { payer_msisdn: string | null } | null;
  status: 'pending' | 'needs_review';
  review_reason: string | null;
  created_at: string;
  tenants: { name: string; subscription_status: string; freeze_reason: string | null } | null;
}

export async function loadMobileMoneyReview(
  admin: SupabaseClient,
  now: Date,
): Promise<MobileMoneyReview> {
  const appliedSince = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString();
  const [payments, devices, auto, orphans] = await Promise.all([
    admin
      .from('subscription_mm_payments')
      .select(
        'id, plan, billing_interval, amount, received_amount, transaction_ref, payer_msisdn, sms_id, status, review_reason, created_at, tenants(name, subscription_status, freeze_reason), sms:subscription_mm_sms!subscription_mm_payments_sms_id_fkey(payer_msisdn)',
      )
      .in('status', ['pending', 'needs_review'])
      .order('created_at', { ascending: true })
      .limit(100),
    admin
      .from('subscription_mm_devices')
      .select('device_id, last_ping_at, last_sms_at, balance_enc')
      .order('last_ping_at', { ascending: false, nullsFirst: false })
      .limit(5),
    admin
      .from('subscription_mm_payments')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'applied')
      .is('decided_at', null)
      .gt('created_at', appliedSince),
    admin
      .from('subscription_mm_sms')
      .select(
        'transaction_ref, amount, payer_msisdn, received_at, balance_check, conflict_at, linked:subscription_mm_payments!subscription_mm_payments_sms_id_fkey(id)',
      )
      .is('consumed_by', null)
      .gt('received_at', appliedSince)
      .order('received_at', { ascending: false })
      .limit(200),
  ]);
  if (payments.error || devices.error || auto.error || orphans.error) {
    throw new ServiceError('Paiements illisibles', 'INTERNAL');
  }

  const late = now.getTime() - SMS_LATE_MS;
  const orphanRows = (
    (orphans.data ?? []) as unknown as Array<{
      transaction_ref: string;
      amount: number;
      payer_msisdn: string | null;
      received_at: string;
      balance_check: string;
      conflict_at: string | null;
      linked: { id: string }[] | null;
    }>
  ).filter((o) => !o.linked || o.linked.length === 0);
  // Declaration sans SMS rattache (payeur different) : le payeur lu dans le SMS
  // libre du meme numero reste visible pour la personne qui tranche.
  const orphanPayer = new Map(orphanRows.map((o) => [o.transaction_ref, o.payer_msisdn]));
  return {
    items: ((payments.data ?? []) as unknown as PaymentRow[]).map((r) => ({
      id: r.id,
      restaurant: r.tenants?.name ?? '?',
      plan: r.plan,
      billingInterval: r.billing_interval,
      expected: Number(r.amount),
      received: r.received_amount === null ? null : Number(r.received_amount),
      transactionRef: r.transaction_ref,
      payerMsisdn: r.payer_msisdn,
      smsPayerMsisdn: r.sms?.payer_msisdn ?? orphanPayer.get(r.transaction_ref) ?? null,
      status: r.status,
      reason:
        r.status === 'pending'
          ? new Date(r.created_at).getTime() < late
            ? 'sms_en_retard'
            : 'sms_attendu'
          : (r.review_reason ?? 'a_verifier'),
      freezeReason:
        r.tenants?.subscription_status === 'frozen' ? (r.tenants.freeze_reason ?? null) : null,
      hasSms: r.sms_id !== null,
      createdAt: r.created_at,
    })),
    devices: (devices.data ?? []).map((d) => ({
      deviceId: d.device_id as string,
      lastPingAt: (d.last_ping_at as string | null) ?? null,
      lastSmsAt: (d.last_sms_at as string | null) ?? null,
      balanceSet: Boolean(d.balance_enc),
    })),
    orphanSms: orphanRows.map((o) => ({
      transactionRef: o.transaction_ref,
      amount: Number(o.amount),
      payerMsisdn: o.payer_msisdn,
      receivedAt: o.received_at,
      balanceVerified: o.balance_check === 'ok',
      conflict: o.conflict_at !== null,
    })),
    autoConfirmed30d: auto.count ?? 0,
    balanceKeyConfigured: isBalanceKeyConfigured(),
  };
}
