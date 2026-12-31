import { FREEZE_REASONS } from './freeze-reason';
import { keepOpenRefusal } from './keep-open';
import { isTrialLapsed } from './tenant-lock';

/**
 * Echeance d'un restaurant, vue par ATTABL : a-t-il paye, jusqu'a quand, faut-il
 * le relancer ? Calcul pur, partage par la console et le resume du matin.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Rouge et orange : decision du proprietaire du 2026-12-29. */
const RED_DAYS = 3;
const ORANGE_DAYS = 7;
/** Une longue periode (3 mois ou plus) se prepare un mois avant. */
const LONG_PERIOD_MONTHS = 3;
const LONG_PERIOD_NOTICE_DAYS = 30;
/** Stripe met parfois quelques heures a annoncer un renouvellement. */
const CARD_RENEWAL_GRACE_DAYS = 2;

export type DueState = 'paid' | 'awaiting_payment' | 'to_chase' | 'late' | 'unknown' | 'trial';
export type DueUrgency = 'red' | 'orange' | 'notice' | null;
/**
 * Le geste a mettre en avant : enregistrer une periode payee, garder ouvert,
 * rouvrir un essai fini, confirmer un paiement Orange Money declare, lever la
 * suspension posee par ATTABL (avant tout autre geste), ou rien (a jour, ou
 * affaire a regler dans Stripe).
 */
export type DueAction =
  'renew' | 'keep_open' | 'reopen' | 'confirm_payment' | 'lift_suspension' | 'none';

export interface DueTenantRow {
  id: string;
  name: string;
  slug: string;
  currency: string | null;
  subscription_plan: string | null;
  subscription_status: string | null;
  billing_interval: string | null;
  freeze_reason: string | null;
  trial_ends_at: string | null;
  subscription_current_period_end: string | null;
  stripe_subscription_id: string | null;
  is_active: boolean;
  suspended_at: string | null;
}

export interface DuePayment {
  date: string;
  /** Unites mineures : FCFA entiers, centimes pour EUR et USD. */
  amount: number;
  currency: string;
  method: string;
  reference: string;
  /** Duree payee en mois, `null` si la ligne ne la dit pas. */
  months: number | null;
}

export interface DueContext {
  lastPayment: DuePayment | null;
  /** Paiement Orange Money declare par le restaurant, pas encore confirme. */
  declaredPayment: boolean;
  /**
   * Attente ouverte : moyen attendu, date limite, et la fin de periode payee
   * qu'elle prolonge (`null` pour un essai).
   */
  keptOpen: { method: string; until: string; renewsPeriodEnd: string | null } | null;
  /** Proprietaire du restaurant, pour le relancer. */
  contact: { email: string | null; phone: string | null };
  /** Dernier rappel d'echeance parti par e-mail au restaurant. */
  lastReminderAt: string | null;
}

export interface DueDate {
  id: string;
  name: string;
  slug: string;
  plan: string | null;
  currency: string | null;
  state: DueState;
  urgency: DueUrgency;
  /**
   * `null` : date inconnue, ou qui ne dit rien du retard. Une carte refusee ou un
   * litige : Stripe avance la fin de periode avant de tenter le prelevement.
   */
  endsAt: string | null;
  /** Jours restants, arrondis au-dessus. Negatif : jours de retard. */
  daysLeft: number | null;
  paidMonths: number | null;
  lastPayment: DuePayment | null;
  expectedMethod: string | null;
  freezeReason: string | null;
  /** Prelevee toute seule par Stripe : jamais a relancer. */
  autoRenews: boolean;
  /** Jamais abonne : essai en cours ou fini. */
  onTrial: boolean;
  suspended: boolean;
  /** Le service est coupe en ce moment, meme si un paiement est attendu. */
  closed: boolean;
  action: DueAction;
  contact: { email: string | null; phone: string | null };
  lastReminderAt: string | null;
}

function daysUntil(end: string, now: number): number {
  const days = (Date.parse(end) - now) / DAY_MS;
  // `|| 0` : pas de zero negatif.
  return (days > 0 ? Math.ceil(days) : Math.trunc(days)) || 0;
}

/** Gels venus de la carte : la date enregistree ne dit rien du retard. */
const CARD_FREEZES: readonly string[] = [
  FREEZE_REASONS.DISPUTE,
  FREEZE_REASONS.STRIPE_UNPAID,
  FREEZE_REASONS.PAST_DUE_OVERDUE,
];

function actionOf(
  row: DueTenantRow,
  state: DueState,
  suspended: boolean,
  onTrial: boolean,
  trialOver: boolean,
  declaredPayment: boolean,
  now: number,
): DueAction {
  if (suspended) return 'lift_suspension';
  // La base refuse tout paiement, meme confirme par une personne, tant qu'une
  // carte est enregistree ou qu'un litige est ouvert.
  if (row.stripe_subscription_id || row.freeze_reason === FREEZE_REASONS.DISPUTE) return 'none';
  if (declaredPayment) return 'confirm_payment';
  if (row.freeze_reason === FREEZE_REASONS.STRIPE_UNPAID) return 'none';
  // Gel sans cause connue : la base refuse de le lever par un paiement.
  if (row.subscription_status === 'frozen' && !row.freeze_reason) return 'none';
  if (state === 'awaiting_payment') return 'renew';
  // Actif sans date connue : enregistrer sa periode lui en donne une.
  if (state === 'unknown' && !onTrial) return 'renew';
  if (state !== 'to_chase' && state !== 'late') return 'none';
  if (!onTrial) return 'renew';
  // Meme regle que le bouton et le serveur.
  if (keepOpenRefusal({ ...row, deleted_at: null }, now)) return 'none';
  return trialOver ? 'reopen' : 'keep_open';
}

/** `null` : rien a suivre (resilie ou en pause, sans paiement a confirmer). */
export function dueDateOf(row: DueTenantRow, context: DueContext, now: number): DueDate | null {
  const status = row.subscription_status;
  const stopped = status === 'cancelled' || status === 'paused';
  if (stopped && !context.declaredPayment) return null;

  const trialOver =
    (status === 'frozen' && row.freeze_reason === 'trial_expired') || isTrialLapsed(row, now);
  const onTrial = status === 'trial' || trialOver;
  // Ferme sans gel ni date : ancienne suspension, la console la dit suspendue.
  const suspended =
    row.suspended_at !== null ||
    (!row.is_active && !trialOver && ['trial', 'active', 'past_due'].includes(status ?? ''));
  const ownEnd = onTrial ? row.trial_ends_at : row.subscription_current_period_end;
  const wait = context.keptOpen;
  const sameDate = (a: string | null, b: string | null) =>
    a !== null && b !== null && Date.parse(a) === Date.parse(b);
  // Une attente ne vaut que pour la date qu'elle prolonge, et jusqu'a la sienne.
  const keptOpen =
    wait !== null &&
    Date.parse(wait.until) > now &&
    (wait.renewsPeriodEnd
      ? status === 'active' && sameDate(wait.renewsPeriodEnd, ownEnd)
      : status === 'trial' && sameDate(wait.until, ownEnd));
  const endsAt = keptOpen ? wait.until : ownEnd;
  const daysLeft = endsAt ? daysUntil(endsAt, now) : null;
  const ended = endsAt !== null && Date.parse(endsAt) <= now;
  const autoRenews = row.stripe_subscription_id !== null;
  const paidMonths = onTrial
    ? null
    : ((autoRenews ? null : context.lastPayment?.months) ??
      (row.billing_interval === 'yearly' ? 12 : row.billing_interval === 'monthly' ? 1 : null));

  const awaiting = context.declaredPayment || keptOpen;

  const notice = (paidMonths ?? 0) >= LONG_PERIOD_MONTHS ? LONG_PERIOD_NOTICE_DAYS : ORANGE_DAYS;

  let state: DueState;
  if (awaiting) state = 'awaiting_payment';
  else if (status === 'frozen' || status === 'past_due' || trialOver) state = 'late';
  else if (daysLeft === null) state = 'unknown';
  else if (autoRenews) state = daysLeft <= -CARD_RENEWAL_GRACE_DAYS ? 'late' : 'paid';
  else if (ended) state = 'late';
  else if (daysLeft <= notice) state = 'to_chase';
  else state = onTrial ? 'trial' : 'paid';

  // Impaye par carte ou litige : la date enregistree n'est pas celle de l'impaye.
  const misleading =
    state === 'late' &&
    (!ended ||
      status === 'past_due' ||
      (status === 'frozen' && CARD_FREEZES.includes(row.freeze_reason ?? '')));

  let urgency: DueUrgency = null;
  if (state === 'late') urgency = 'red';
  else if (daysLeft !== null && (state === 'to_chase' || state === 'awaiting_payment')) {
    if (daysLeft <= RED_DAYS) urgency = 'red';
    else if (daysLeft <= ORANGE_DAYS) urgency = 'orange';
    else if (state === 'to_chase') urgency = 'notice';
  }

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    plan: row.subscription_plan,
    currency: row.currency,
    state,
    urgency,
    endsAt: misleading ? null : endsAt,
    daysLeft: misleading ? null : daysLeft,
    paidMonths,
    lastPayment: context.lastPayment,
    expectedMethod: context.declaredPayment ? 'orange_money' : keptOpen ? wait.method : null,
    freezeReason: status === 'frozen' ? row.freeze_reason : null,
    autoRenews,
    onTrial,
    suspended,
    closed: suspended || !row.is_active || status === 'frozen' || stopped || trialOver,
    action: actionOf(row, state, suspended, onTrial, trialOver, context.declaredPayment, now),
    contact: context.contact,
    lastReminderAt: context.lastReminderAt,
  };
}

/** En retard d'abord, puis la fin la plus proche, echeances inconnues a la fin. */
export function compareDueDates(a: DueDate, b: DueDate): number {
  const late = Number(b.state === 'late') - Number(a.state === 'late');
  if (late !== 0) return late;
  return (
    (a.daysLeft ?? Number.MAX_SAFE_INTEGER) - (b.daysLeft ?? Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name)
  );
}
