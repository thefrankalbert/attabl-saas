import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { journaliserConfigManquante } from '@/lib/config-manquante';
import { PLAN_NAMES } from '@/lib/plans/features';
import { PLAN_TOTALS } from '@/lib/billing/pricing';
import type { BillingInterval, SubscriptionPlan } from '@/types/billing';
import { isoToZonedDay, resolveTenantTimezone } from '@/lib/timezones';
import type { EmailService } from './email.types';
import { SMS_LATE_MS } from './mobile-money-review.service';
import { orangeMoneyOpenFor } from '@/lib/billing/orange-money/availability';

const DAY_MS = 24 * 3600 * 1000;
/** Gel 3 jours apres l'echeance impayee (decision du proprietaire, 2026-12-12). */
export const MOBILE_MONEY_GRACE_DAYS = 3;
/** Un paiement declare il y a moins de 72 h retient le gel : il est peut-etre en route. */
const PENDING_GRACE_HOURS = 72;
/** Telephone sans signal au-dela : alerte. */
const SILENT_MS = 6 * 3600 * 1000;
const BATCH = 200;
const FREEZE_BATCH = 25;
const MAX_OWNERS = 3;

interface DueRenewal {
  payment_id: string;
  tenant_id: string;
  plan: Exclude<SubscriptionPlan, 'enterprise'>;
  billing_interval: BillingInterval;
  period_end: string;
  reminder: 'd7' | 'd3' | 'd0';
}

export interface MobileMoneyHourlyResult {
  reminded: number;
  frozen: number;
  alerts: number;
}

/** JJ/MM/AAAA au fuseau du restaurant, comme sur sa page d'abonnement. */
function formatDate(iso: string, country?: string | null): string {
  return isoToZonedDay(iso, resolveTenantTimezone({ country })).split('-').reverse().join('/');
}

/**
 * Horloge des abonnements payes par Orange Money, passee chaque heure :
 *   1. rappels de renouvellement a J-7, J-3 et J0 (un seul par echeance,
 *      memorise sur la ligne de paiement) ;
 *   2. gel 3 jours apres l'echeance impayee (`mm_freeze_overdue`) ;
 *   3. alerte a ATTABL : paiement sans SMS depuis 2 h, paiement a regarder,
 *      telephone muet depuis 6 h. Chaque alerte part une seule fois.
 */
export function createMobileMoneyRenewalService(
  admin: SupabaseClient,
  deps: {
    email: Pick<EmailService, 'sendRenewalReminderEmail' | 'sendMobileMoneyAlertEmail'>;
    appUrl: string;
    alertEmail: string | null;
  },
) {
  async function ownerEmails(tenantId: string): Promise<string[]> {
    const { data, error } = await admin
      .from('admin_users')
      .select('email')
      .eq('tenant_id', tenantId)
      .contains('postes', ['owner'])
      .eq('is_active', true)
      .is('deleted_at', null)
      .limit(MAX_OWNERS);
    if (error) throw new Error('Lecture des proprietaires impossible');
    return (data ?? [])
      .map((r: { email: string | null }) => r.email)
      .filter((e: string | null): e is string => !!e);
  }

  async function markReminded(due: DueRenewal, now: Date): Promise<void> {
    // L'echeance est memorisee avec le rappel : prolongee a la main, elle
    // repart de zero (rappels J-7, J-3, J0 a nouveau).
    const { error } = await admin.rpc('mm_mark_reminded', {
      p_payment_id: due.payment_id,
      p_reminder: due.reminder,
      p_period_end: due.period_end,
      p_now: now.toISOString(),
    });
    if (error) {
      logger.error('Orange Money: rappel envoye mais non memorise', error, {
        tenantId: due.tenant_id,
      });
    }
  }

  async function remindOne(due: DueRenewal, now: Date): Promise<boolean> {
    const recipients = await ownerEmails(due.tenant_id);
    if (recipients.length === 0) {
      await markReminded(due, now);
      return false;
    }
    const { data: tenant } = await admin
      .from('tenants')
      .select('name, slug, currency, country')
      .eq('id', due.tenant_id)
      .maybeSingle();
    const t = tenant as {
      name?: string;
      slug?: string;
      currency?: string | null;
      country?: string | null;
    } | null;
    if (!t?.slug) return false;
    // Le rappel Orange Money (montant, paiement verifie automatiquement) ne
    // vaut que pour une periode payee par Orange Money dans une devise
    // qu'Orange Money encaisse. Periode enregistree a la main, ou devise hors
    // Orange Money : rappel neutre qui renvoie vers ATTABL.
    const { data: payment, error: paymentError } = await admin
      .from('subscription_mm_payments')
      .select('operator')
      .eq('id', due.payment_id)
      .eq('tenant_id', due.tenant_id)
      .maybeSingle();
    if (paymentError) throw new Error('Lecture du paiement impossible');
    const operator = (payment as { operator?: string } | null)?.operator;
    const renewWith =
      operator === 'orange_money' && orangeMoneyOpenFor(t.currency) ? 'orange_money' : 'contact';
    const msLeft = new Date(due.period_end).getTime() - now.getTime();
    let sent = 0;
    for (const to of recipients) {
      const result = await deps.email.sendRenewalReminderEmail(to, {
        renewWith,
        restaurantName: t.name ?? 'Votre restaurant',
        subscriptionUrl: `${deps.appUrl}/sites/${t.slug}/admin/subscription`,
        daysLeft: Math.max(1, Math.ceil(msLeft / DAY_MS)),
        periodEndLabel: formatDate(due.period_end, t.country),
        amount: PLAN_TOTALS[due.plan][due.billing_interval],
        planLabel: PLAN_NAMES[due.plan],
      });
      if (result.success) sent += 1;
    }
    // Aucun envoi reussi : rien n'est memorise, le passage suivant reessaie.
    if (sent === 0) return false;
    await markReminded(due, now);
    return true;
  }

  async function sendReminders(now: Date): Promise<number> {
    const { data, error } = await admin.rpc('mm_renewals_due', {
      p_now: now.toISOString(),
      p_limit: BATCH,
    });
    if (error) throw new Error('Lecture des echeances impossible');
    let reminded = 0;
    for (const due of (data ?? []) as DueRenewal[]) {
      try {
        if (await remindOne(due, now)) reminded += 1;
      } catch (err) {
        logger.error('Orange Money: rappel impossible', err, { tenantId: due.tenant_id });
      }
    }
    return reminded;
  }

  async function freezeOverdue(now: Date): Promise<number> {
    const { data, error } = await admin.rpc('mm_freeze_overdue', {
      p_now: now.toISOString(),
      p_grace: `${MOBILE_MONEY_GRACE_DAYS} days`,
      p_pending_grace: `${PENDING_GRACE_HOURS} hours`,
      p_limit: FREEZE_BATCH,
    });
    if (error) throw new Error('Gel des abonnements Orange Money impossible');
    return typeof data === 'number' ? data : 0;
  }

  async function sendAlerts(now: Date): Promise<number> {
    if (!deps.alertEmail) {
      journaliserConfigManquante(
        'Orange Money: MOBILE_MONEY_ALERT_EMAIL absent, alertes non envoyees',
      );
      return 0;
    }
    const lateCutoff = new Date(now.getTime() - SMS_LATE_MS).toISOString();
    const [late, review, devices] = await Promise.all([
      admin
        .from('subscription_mm_payments')
        .select('id, transaction_ref, tenants(name)')
        .eq('status', 'pending')
        .is('alerted_at', null)
        .lt('created_at', lateCutoff)
        .limit(50),
      admin
        .from('subscription_mm_payments')
        .select('id, transaction_ref, tenants(name)')
        .eq('status', 'needs_review')
        .is('alerted_at', null)
        .limit(50),
      admin
        .from('subscription_mm_devices')
        .select('device_id, last_ping_at, last_sms_at')
        .is('silent_alerted_at', null),
    ]);
    if (late.error || review.error || devices.error) {
      throw new Error('Lecture des alertes impossible');
    }
    type Row = { id: string; transaction_ref: string; tenants: { name: string } | null };
    const lines: string[] = [];
    const paymentIds: string[] = [];
    for (const r of (late.data ?? []) as unknown as Row[]) {
      lines.push(`${r.tenants?.name ?? '?'} : SMS non recu apres 2 h (${r.transaction_ref})`);
      paymentIds.push(r.id);
    }
    for (const r of (review.data ?? []) as unknown as Row[]) {
      lines.push(`${r.tenants?.name ?? '?'} : paiement a verifier (${r.transaction_ref})`);
      paymentIds.push(r.id);
    }
    const silentIds: string[] = [];
    for (const d of devices.data ?? []) {
      const last = Math.max(
        d.last_ping_at ? new Date(d.last_ping_at as string).getTime() : 0,
        d.last_sms_at ? new Date(d.last_sms_at as string).getTime() : 0,
      );
      if (now.getTime() - last > SILENT_MS) {
        lines.push(`Telephone de verification muet depuis plus de 6 h (${d.device_id as string})`);
        silentIds.push(d.device_id as string);
      }
    }
    if (lines.length === 0) return 0;

    const result = await deps.email.sendMobileMoneyAlertEmail(deps.alertEmail, {
      lines,
      consoleUrl: `${deps.appUrl}/admin/platform`,
    });
    // Non envoyee : rien n'est memorise, le passage suivant retente.
    if (!result.success) return 0;
    const stamp = now.toISOString();
    if (paymentIds.length > 0) {
      await admin
        .from('subscription_mm_payments')
        .update({ alerted_at: stamp })
        .in('id', paymentIds);
    }
    if (silentIds.length > 0) {
      await admin
        .from('subscription_mm_devices')
        .update({ silent_alerted_at: stamp })
        .in('device_id', silentIds);
    }
    return lines.length;
  }

  return {
    async run(now: Date): Promise<MobileMoneyHourlyResult> {
      const reminded = await sendReminders(now);
      const frozen = await freezeOverdue(now);
      const alerts = await sendAlerts(now);
      logger.info('Orange Money: passage horaire', { reminded, frozen, alerts });
      return { reminded, frozen, alerts };
    },
  };
}
