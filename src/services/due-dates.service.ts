import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import {
  compareDueDates,
  dueDateOf,
  type DueContext,
  type DueDate,
  type DueTenantRow,
} from '@/lib/billing/due-dates';
import { freezeReasonLabel } from '@/lib/billing/freeze-reason';
import { ServiceError } from './errors';
import type { DueSummaryEmailData, EmailService } from './email.types';

/** Au-dela, un retard n'est plus rappele chaque matin : la console le garde. */
const LATE_MAIL_DAYS = 30;
/** Un paiement attendu redevient a regarder dans la derniere semaine. */
const AWAITING_MAIL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Une lecture qui ne repond pas ne retient pas le resume du stock. */
const READ_TIMEOUT_MS = 10_000;
/** PostgREST coupe la en silence. */
const MAX_ROWS = 1000;

interface PaymentRow {
  tenant_id: string;
  operator: string;
  status: string;
  amount: number;
  currency: string;
  payment_method: string | null;
  transaction_ref: string;
  months: number | null;
  billing_interval: string;
  decided_at: string | null;
  created_at: string;
  reminders_for: string | null;
  reminder_d7_at: string | null;
  reminder_d3_at: string | null;
  reminder_d0_at: string | null;
}

interface TenantRow extends DueTenantRow {
  phone: string | null;
  activation_events: Record<string, unknown> | null;
  owners: { email: string | null; phone: string | null }[] | null;
}

interface KeepOpenRow {
  tenant_id: string | null;
  metadata: { expected_method?: string; next?: { trial_ends_at?: string } } | null;
}

/** Le plus recent, ou `null`. Ce qui n'est pas une date est ignore. */
function latest(dates: unknown[]): string | null {
  const known = dates.filter((d): d is string => typeof d === 'string' && !isNaN(Date.parse(d)));
  return known.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

/**
 * Dernier rappel d'echeance parti : ceux de l'essai (J-7, J-3, J0) ou ceux de la
 * periode payee en cours, jamais ceux d'une fin deja repoussee. Sans adresse, la base note un rappel que personne n'a
 * recu : il ne compte pas.
 */
function lastReminder(row: TenantRow, applied: PaymentRow[]): string | null {
  if (!row.owners?.some((o) => o.email)) return null;
  if (row.subscription_status === 'trial' || row.freeze_reason === 'trial_expired') {
    const from = Date.parse(row.trial_ends_at ?? '') - 8 * DAY_MS;
    return latest(
      Object.entries(row.activation_events ?? {})
        .filter(([key, at]) => /^trial_end_j\d+_sent$/.test(key) && Date.parse(String(at)) >= from)
        .map(([, at]) => at),
    );
  }
  const end = row.subscription_current_period_end;
  const paid = applied.find(
    (p) => p.reminders_for && end && Date.parse(p.reminders_for) === Date.parse(end),
  );
  return paid ? latest([paid.reminder_d7_at, paid.reminder_d3_at, paid.reminder_d0_at]) : null;
}

/**
 * Echeances de tous les restaurants suivis, la plus pressante d'abord.
 * Client service_role : lecture de plateforme, derriere la garde super
 * administrateur ou le secret des taches planifiees.
 */
export async function loadDueDates(admin: SupabaseClient, now: Date): Promise<DueDate[]> {
  // ponytail: une lecture par table, 1000 lignes au plus, les plus recentes
  // d'abord ; paginer des que l'erreur ci-dessous apparait au journal.
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const [tenants, payments, keptOpen] = await Promise.all([
    admin
      .from('tenants')
      .select(
        'id, name, slug, currency, subscription_plan, subscription_status, billing_interval, freeze_reason, trial_ends_at, subscription_current_period_end, stripe_subscription_id, is_active, suspended_at, phone, activation_events, owners:admin_users(email, phone)',
      )
      .neq('slug', '__platform')
      .is('deleted_at', null)
      .contains('owners.postes', ['owner'])
      .eq('owners.is_active', true)
      .is('owners.deleted_at', null)
      .order('created_at', { referencedTable: 'owners' })
      .abortSignal(signal),
    admin
      .from('subscription_mm_payments')
      .select(
        'tenant_id, operator, status, amount, currency, payment_method, transaction_ref, months, billing_interval, decided_at, created_at, reminders_for, reminder_d7_at, reminder_d3_at, reminder_d0_at',
      )
      .order('created_at', { ascending: false })
      .abortSignal(signal),
    admin
      .from('platform_audit_log')
      .select('tenant_id, metadata')
      .eq('action', 'keep_open_tenant')
      .order('created_at', { ascending: false })
      .abortSignal(signal),
  ]);
  const error = tenants.error ?? payments.error ?? keptOpen.error;
  if (error) throw new ServiceError('Échéances illisibles', 'INTERNAL', error);
  if ([tenants, payments, keptOpen].some((r) => (r.data?.length ?? 0) >= MAX_ROWS)) {
    logger.error('Echeances: 1000 lignes lues, la liste est peut-etre incomplete');
  }

  type History = Pick<DueContext, 'lastPayment' | 'declaredPayment'>;
  const contexts = new Map<string, History>();
  const applied = new Map<string, PaymentRow[]>();
  const openings = new Map<string, { method: string; until: string }[]>();
  const contextOf = (tenantId: string): History => {
    let context = contexts.get(tenantId);
    if (!context) {
      context = { lastPayment: null, declaredPayment: false };
      contexts.set(tenantId, context);
    }
    return context;
  };

  const seen = new Set<string>();
  for (const p of (payments.data ?? []) as PaymentRow[]) {
    const context = contextOf(p.tenant_id);
    // Seul le paiement le plus recent dit s'il en reste un a confirmer.
    if (!seen.has(p.tenant_id)) {
      seen.add(p.tenant_id);
      context.declaredPayment = p.status === 'pending' || p.status === 'needs_review';
    }
    if (p.status !== 'applied') continue;
    applied.set(p.tenant_id, [...(applied.get(p.tenant_id) ?? []), p]);
    if (!context.lastPayment) {
      context.lastPayment = {
        date: p.decided_at ?? p.created_at,
        amount: Number(p.amount),
        currency: p.currency,
        method: p.payment_method ?? p.operator,
        reference: p.transaction_ref,
        months: p.months ?? (p.billing_interval === 'yearly' ? 12 : 1),
      };
    }
  }
  for (const { tenant_id, metadata } of (keptOpen.data ?? []) as KeepOpenRow[]) {
    const until = metadata?.next?.trial_ends_at;
    if (!tenant_id || !until || !metadata?.expected_method) continue;
    const opening = { method: metadata.expected_method, until };
    openings.set(tenant_id, [...(openings.get(tenant_id) ?? []), opening]);
  }

  return ((tenants.data ?? []) as TenantRow[])
    .map((row) =>
      dueDateOf(
        row,
        {
          ...contextOf(row.id),
          // Celle de la fin en cours : une tentative ratee est aussi au journal.
          keptOpen:
            openings
              .get(row.id)
              ?.find((o) => Date.parse(o.until) === Date.parse(row.trial_ends_at ?? '')) ?? null,
          contact: {
            email: row.owners?.find((o) => o.email)?.email ?? null,
            phone: row.owners?.find((o) => o.phone)?.phone ?? row.phone,
          },
          lastReminderAt: lastReminder(row, applied.get(row.id) ?? []),
        },
        now.getTime(),
      ),
    )
    .filter((due) => due !== null)
    .sort(compareDueDates);
}

function dayLabel(iso: string): string {
  const [year, month, day] = new Date(iso).toISOString().slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

/** Pourquoi il est en retard, quand aucune date ne le dit. */
function lateCause({ freezeReason, closed }: DueDate): string {
  return (
    freezeReasonLabel(freezeReason) ??
    (closed ? 'gelé, cause inconnue' : 'paiement par carte refusé')
  );
}

function dueLine(due: DueDate, now: Date): string {
  const { name, state, endsAt, onTrial } = due;
  if (state === 'late' && !endsAt) return `${name} : ${lateCause(due)}`;
  if (state === 'awaiting_payment' && due.closed) return `${name} : fermé, paiement à confirmer`;
  if (!endsAt) return name;
  // Des jours de calendrier, comme la date affichee a cote.
  const day = (at: number) => Math.floor(at / DAY_MS);
  const left = day(Date.parse(endsAt)) - day(now.getTime());
  const days = Math.abs(left);
  const count = `${days} jour${days > 1 ? 's' : ''}`;
  const when = left < 0 ? `depuis ${count}` : left === 0 ? "aujourd'hui" : `dans ${count}`;
  const trial = !onTrial ? '' : state === 'late' ? ', essai terminé' : ', essai';
  return `${name} : ${dayLabel(endsAt)} (${when}${trial})`;
}

/** Ce qu'il y a a faire ce matin, ou `null`. Calcul pur. */
export function buildDueSummary(dues: DueDate[], now: Date): DueSummaryEmailData['groups'] | null {
  const open = dues.filter((d) => !d.suspended);
  const late = open.filter((d) => d.state === 'late');
  const recent = late.filter((d) => d.daysLeft !== null && d.daysLeft >= -LATE_MAIL_DAYS);
  const chase = open.filter((d) => d.state === 'to_chase');
  const awaiting = open.filter(
    (d) =>
      d.state === 'awaiting_payment' &&
      (d.closed || (d.daysLeft !== null && d.daysLeft <= AWAITING_MAIL_DAYS)),
  );
  // Sans date (litige, carte refusee, echeance inconnue), rien ne dit quand
  // s'arreter : ces lignes s'ajoutent, mais ne font pas partir l'e-mail seules.
  if (recent.length + chase.length + awaiting.length === 0) return null;
  return [
    { title: 'En retard', dues: [...recent, ...late.filter((d) => d.daysLeft === null)] },
    { title: 'À relancer', dues: chase },
    { title: 'Paiement attendu', dues: awaiting },
    { title: 'Échéance inconnue', dues: open.filter((d) => d.state === 'unknown') },
  ]
    .filter((g) => g.dues.length > 0)
    .map((g) => ({ title: g.title, lines: g.dues.map((d) => dueLine(d, now)) }));
}

/** Adresse d'ATTABL pour ses alertes, ou `null` : la console le signale. */
export function platformAlertEmail(): string | null {
  return process.env.MOBILE_MONEY_ALERT_EMAIL?.trim() || null;
}

export interface DueSummaryDeps {
  admin: SupabaseClient;
  email: Pick<EmailService, 'sendDueSummaryEmail'>;
  to: string | null;
  appUrl: string;
}

/** Un e-mail par passage, seulement s'il y a quelque chose a faire. */
export async function sendDueSummary(
  { admin, email, to, appUrl }: DueSummaryDeps,
  now: Date,
): Promise<'sent' | 'nothing' | 'no_address' | 'failed'> {
  const groups = buildDueSummary(await loadDueDates(admin, now), now);
  if (!groups) return 'nothing';
  if (!to) {
    logger.error('Echeances: MOBILE_MONEY_ALERT_EMAIL absent, resume du matin non envoye');
    // La console le dit (Reglages) : la tache, elle, n'est pas en panne.
    return 'no_address';
  }
  const result = await email.sendDueSummaryEmail(to, {
    groups,
    consoleUrl: `${appUrl}/admin/platform`,
  });
  return result.success ? 'sent' : 'failed';
}
