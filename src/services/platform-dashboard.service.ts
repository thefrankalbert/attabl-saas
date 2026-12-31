import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import type { DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

/**
 * Chiffres du tableau de bord de la console. Regles communes :
 *   - `null` : lecture ratee. Jamais rendu comme un zero ;
 *   - XOF et XAF s'additionnent en FCFA, EUR et USD restent a part ;
 *   - les paiements par carte (Stripe) ne sont pas en base : jamais comptes ;
 *   - les mois sont ceux du calendrier UTC, comme les echeances de la console.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = 12;
const EXPECTED_WITHIN_DAYS = 30;
const MOVEMENTS_LIMIT = 20;
const READ_TIMEOUT_MS = 10_000;
/** PostgREST coupe la en silence. */
const MAX_ROWS = 1000;

/** A retirer une par une quand la base saura repondre. */
const LIMITS = {
  /** Les paiements par carte sont chez Stripe : non comptes. */
  cardPaymentsExcluded: true,
  /** Un paiement manuel ou Orange Money rembourse reste compte. */
  manualRefundsNotDeducted: true,
  /** Rien ne distingue un compte interne d'un client : il est compte. */
  internalAccountsIncluded: true,
  /** Essai fini, impaye : la base ne date pas ces coupures, absentes des mouvements. */
  automaticClosuresMissing: true,
} as const;

/** `fcfa` en francs entiers, `eur` et `usd` en centimes. */
export interface Amounts {
  fcfa: number;
  eur: number;
  usd: number;
}

export interface CollectedMonth extends Amounts {
  /** `AAAA-MM`. */
  month: string;
}

export interface ExpectedMoney {
  /** Restaurants concernes : montant connu + `unknown` + `byCard`. */
  restaurants: number;
  /** `null` : aucun montant connu, a afficher "inconnu". Zero si `restaurants` vaut 0. */
  amounts: Amounts | null;
  /** Restaurants sans paiement connu : leur montant manque a la somme. */
  unknown: number;
  /** Restaurants preleves par carte : leur montant est chez Stripe, il manque a la somme. */
  byCard: number;
}

/** Chaque restaurant hors corbeille est dans un seul groupe ; `arrivedThisMonth` est a part. */
export interface ClientCounts {
  paying: number;
  trial: number;
  /** Ouvert, mais carte refusee ou periode payee finie, meme en attente d'un paiement. */
  unpaid: number;
  /** Suspendu, gele, resilie, en pause ou essai fini. */
  closed: number;
  /** Actif sans aucune preuve de paiement en base, ou sans echeance connue. */
  unknown: number;
  arrivedThisMonth: number;
}

export type MovementKind =
  'payment' | 'kept_open' | 'blocked' | 'unblocked' | 'trashed' | 'restored' | 'arrived';

export interface Movement {
  kind: MovementKind;
  /** ISO. */
  at: string;
  tenantId: string;
  /** `null` : restaurant introuvable. */
  tenantName: string | null;
  /** Paiement seulement, en unites mineures de `currency`. */
  payment: { amount: number; currency: string; method: string } | null;
  /** Garde ouvert seulement : dernier jour sans paiement (ISO). */
  keptOpenUntil: string | null;
  /** Suspension levee ou sortie de corbeille, mais l'abonnement le garde ferme. */
  stillClosed: boolean;
}

export interface PlatformDashboard {
  /** Ce que la base ne sait pas dire, a ecrire a l'ecran. */
  limits: typeof LIMITS;
  /** Douze mois, le plus ancien d'abord, le mois en cours en dernier. */
  collected: CollectedMonth[] | null;
  late: ExpectedMoney | null;
  expectedWithin30Days: ExpectedMoney | null;
  /**
   * Un essai fini ou en cours n'est pas une dette : compte ici, hors des deux
   * sommes, sauf si son paiement est annonce ou attendu.
   */
  endedTrials: number | null;
  trialsEndingWithin30Days: number | null;
  clients: ClientCounts | null;
  /**
   * Les plus recents d'abord, sans les coupures automatiques (voir `limits`).
   */
  movements: Movement[] | null;
}

export interface AppliedPayment {
  tenant_id: string;
  operator: string;
  /** Montant attendu. */
  amount: number;
  /** Montant vraiment recu, quand une personne l'a confirme different. */
  received_amount: number | null;
  currency: string;
  payment_method: string | null;
  decided_at: string | null;
  created_at: string;
}

const NO_MONEY: Amounts = { fcfa: 0, eur: 0, usd: 0 };

function add(total: Amounts, amount: number, currency: string): Amounts {
  if (currency === 'XOF' || currency === 'XAF') return { ...total, fcfa: total.fcfa + amount };
  if (currency === 'EUR') return { ...total, eur: total.eur + amount };
  if (currency === 'USD') return { ...total, usd: total.usd + amount };
  // La base refuse toute autre devise : l'ignorer fausserait la somme sans bruit.
  throw new Error(`Devise inconnue: ${currency}`);
}

const monthOf = (iso: string | Date) => new Date(iso).toISOString().slice(0, 7);
const paidAmount = (p: AppliedPayment) => Number(p.received_amount ?? p.amount);
const paidAt = (p: AppliedPayment) => p.decided_at ?? p.created_at;
const firstMonth = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (MONTHS - 1), 1));

export function collectedByMonth(payments: AppliedPayment[], now: Date): CollectedMonth[] {
  const start = firstMonth(now);
  const months = new Map<string, Amounts>();
  for (let i = 0; i < MONTHS; i += 1) {
    months.set(
      monthOf(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))),
      NO_MONEY,
    );
  }
  for (const p of payments) {
    const month = monthOf(paidAt(p));
    const total = months.get(month);
    if (total) months.set(month, add(total, paidAmount(p), p.currency));
  }
  return [...months].map(([month, amounts]) => ({ month, ...amounts }));
}

function expectedMoney(dues: DueDate[]): ExpectedMoney {
  const manual = dues.filter((d) => !d.autoRenews);
  const known = manual.flatMap((d) => (d.lastPayment ? [d.lastPayment] : []));
  return {
    restaurants: dues.length,
    amounts:
      dues.length > 0 && known.length === 0
        ? null
        : known.reduce((total, p) => add(total, p.amount, p.currency), NO_MONEY),
    unknown: manual.length - known.length,
    byCard: dues.length - manual.length,
  };
}

/** Un essai sans paiement annonce ni attendu : personne ne doit rien. */
const owesNothing = (d: DueDate) => d.onTrial && d.state !== 'awaiting_payment';

/** Des jours de calendrier : une attente de 30 jours finit a 23:59 le trentieme. */
function daysAhead(endsAt: string, now: Date): number {
  return Math.floor(Date.parse(endsAt) / DAY_MS) - Math.floor(now.getTime() / DAY_MS);
}

/** Suspendus par ATTABL : rien a leur reclamer, comme dans le resume du matin. */
const isLate = (d: DueDate) => !d.suspended && d.state === 'late';

/** Un paiement deja annonce compte, meme si sa date est passee ou inconnue. */
const isWithin30Days = (d: DueDate, now: Date) =>
  !d.suspended &&
  d.state !== 'late' &&
  (d.endsAt === null
    ? d.state === 'awaiting_payment'
    : daysAhead(d.endsAt, now) <= EXPECTED_WITHIN_DAYS);

export function lateMoney(dues: DueDate[]): ExpectedMoney {
  return expectedMoney(dues.filter((d) => isLate(d) && !owesNothing(d)));
}

export function moneyWithin30Days(dues: DueDate[], now: Date): ExpectedMoney {
  return expectedMoney(dues.filter((d) => isWithin30Days(d, now) && !owesNothing(d)));
}

export function countTrials(
  dues: DueDate[],
  now: Date,
): Pick<PlatformDashboard, 'endedTrials' | 'trialsEndingWithin30Days'> {
  const trials = dues.filter(owesNothing);
  return {
    endedTrials: trials.filter(isLate).length,
    trialsEndingWithin30Days: trials.filter((d) => isWithin30Days(d, now)).length,
  };
}

type ClientGroup = Exclude<keyof ClientCounts, 'arrivedThisMonth'>;

function groupOf(tenant: PlatformTenantRow, due: DueDate | undefined, now: Date): ClientGroup {
  // Sans echeance suivie : resilie ou en pause.
  if (!due) {
    return ['cancelled', 'paused'].includes(tenant.subscription_status ?? '')
      ? 'closed'
      : 'unknown';
  }
  if (due.closed) return 'closed';
  if (due.onTrial) return 'trial';
  if (due.state === 'late' || tenant.subscription_status === 'past_due') return 'unpaid';
  // Periode finie mais garde ouvert, ou paiement seulement annonce : pas encore paye.
  const end = tenant.subscription_current_period_end;
  if (!due.autoRenews && end && Date.parse(end) <= now.getTime()) return 'unpaid';
  if (due.state === 'unknown') return 'unknown';
  return due.autoRenews || due.lastPayment ? 'paying' : 'unknown';
}

export function countClients(
  tenants: PlatformTenantRow[],
  dues: DueDate[],
  now: Date,
): ClientCounts {
  if (tenants.length >= MAX_ROWS) throw new Error('1000 restaurants lus, liste incomplete');
  const byId = new Map(dues.map((d) => [d.id, d]));
  const counts: ClientCounts = {
    paying: 0,
    trial: 0,
    unpaid: 0,
    closed: 0,
    unknown: 0,
    arrivedThisMonth: 0,
  };
  for (const tenant of tenants) {
    if (tenant.deleted_at) continue;
    counts[groupOf(tenant, byId.get(tenant.id), now)] += 1;
    if (monthOf(tenant.created_at) === monthOf(now)) counts.arrivedThisMonth += 1;
  }
  return counts;
}

const AUDIT_KINDS: Record<string, MovementKind> = {
  suspend_tenant: 'blocked',
  unsuspend_tenant: 'unblocked',
  restore_tenant: 'restored',
};

export interface AuditRow {
  action: string;
  target_id: string;
  created_at: string;
  metadata: { open?: unknown } | null;
}

export interface KeptOpenRow {
  tenant_id: string;
  opened_at: string;
  until: string;
}

export function mergeMovements(
  tenants: PlatformTenantRow[],
  payments: AppliedPayment[],
  audit: AuditRow[],
  keptOpen: KeptOpenRow[],
): Movement[] {
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const movement = (
    kind: MovementKind,
    at: string,
    tenantId: string,
    detail: Partial<Pick<Movement, 'payment' | 'keptOpenUntil' | 'stillClosed'>> = {},
  ): Movement => ({
    kind,
    at: new Date(at).toISOString(),
    tenantId,
    tenantName: names.get(tenantId) ?? null,
    payment: null,
    keptOpenUntil: null,
    stillClosed: false,
    ...detail,
  });
  return [
    ...payments.map((p) =>
      movement('payment', paidAt(p), p.tenant_id, {
        payment: {
          amount: paidAmount(p),
          currency: p.currency,
          method: p.payment_method ?? p.operator,
        },
      }),
    ),
    ...keptOpen.map((w) =>
      movement('kept_open', w.opened_at, w.tenant_id, {
        keptOpenUntil: new Date(w.until).toISOString(),
      }),
    ),
    ...audit.map((a) =>
      movement(AUDIT_KINDS[a.action], a.created_at, a.target_id, {
        stillClosed: a.metadata?.open === false,
      }),
    ),
    // Lu sur le restaurant, pas au journal : une fermeture par son proprietaire y est aussi.
    ...tenants.flatMap((t) => (t.deleted_at ? [movement('trashed', t.deleted_at, t.id)] : [])),
    ...tenants.map((t) => movement('arrived', t.created_at, t.id)),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, MOVEMENTS_LIMIT);
}

/** Un bloc rate donne `null` et une ligne au journal, sans toucher aux autres. */
function block<T>(name: string, compute: () => T): T | null {
  try {
    return compute();
  } catch (err) {
    logger.error(`Platform dashboard: ${name} failed`, err);
    return null;
  }
}

/** Les lignes lues, ou une erreur : une liste coupee donnerait une somme fausse. */
function rowsOf<T>({ data, error }: { data: unknown; error: unknown }): T[] {
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('Lecture sans lignes');
  // ponytail: 1000 lignes au plus, paginer quand cette erreur apparait.
  if (data.length >= MAX_ROWS) throw new Error('1000 lignes lues, liste incomplete');
  return data as T[];
}

/**
 * `tenants` (corbeille comprise) et `dueDates` sont deja lus par la console :
 * les passer tels quels, `null` si leur lecture a rate.
 *
 * Client service_role : lecture de plateforme, derriere la garde super
 * administrateur.
 */
export async function loadPlatformDashboard(
  admin: SupabaseClient,
  tenants: PlatformTenantRow[] | null,
  dueDates: DueDate[] | null,
  now: Date,
): Promise<PlatformDashboard> {
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  // Un jour de marge ; le tri par mois ecarte ce qui est de trop.
  const since = new Date(firstMonth(now).getTime() - DAY_MS).toISOString();
  const [paymentsRes, auditRes, keptOpenRes] = await Promise.all([
    admin
      .from('subscription_mm_payments')
      .select(
        'tenant_id, operator, amount, received_amount, currency, payment_method, decided_at, created_at',
      )
      .eq('status', 'applied')
      .or(`decided_at.gte."${since}",and(decided_at.is.null,created_at.gte."${since}")`)
      .abortSignal(signal),
    admin
      .from('platform_audit_log')
      .select('action, target_id, created_at, metadata')
      .in('action', Object.keys(AUDIT_KINDS))
      .not('target_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(MOVEMENTS_LIMIT)
      .abortSignal(signal),
    admin
      .from('subscription_payment_waits')
      .select('tenant_id, opened_at, until')
      .order('opened_at', { ascending: false })
      .limit(MOVEMENTS_LIMIT)
      .abortSignal(signal),
  ]);

  const payments = block('payments', () => rowsOf<AppliedPayment>(paymentsRes));
  const audit = block('audit log', () => rowsOf<AuditRow>(auditRes));
  const keptOpen = block('payment waits', () => rowsOf<KeptOpenRow>(keptOpenRes));

  const trials = dueDates && block('trials', () => countTrials(dueDates, now));

  return {
    limits: LIMITS,
    collected: payments && block('collected', () => collectedByMonth(payments, now)),
    late: dueDates && block('late', () => lateMoney(dueDates)),
    expectedWithin30Days: dueDates && block('expected', () => moneyWithin30Days(dueDates, now)),
    endedTrials: trials && trials.endedTrials,
    trialsEndingWithin30Days: trials && trials.trialsEndingWithin30Days,
    clients: tenants && dueDates && block('clients', () => countClients(tenants, dueDates, now)),
    movements:
      tenants && payments && audit && keptOpen
        ? block('movements', () => mergeMovements(tenants, payments, audit, keptOpen))
        : null,
  };
}
