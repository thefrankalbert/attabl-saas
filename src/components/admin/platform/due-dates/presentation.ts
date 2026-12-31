// Du type DueDate aux mots de l'ecran. Aucune regle d'echeance ici : etat, urgence
// et action arrivent deja calcules par loadDueDates. Les fonctions rendent des
// cles de traduction (admin.platform.dueDates), jamais des phrases.
import type { DueAction, DueDate } from '@/lib/billing/due-dates';
import { keepOpenRefusal } from '@/lib/billing/keep-open';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

export type GroupId = 'late' | 'today' | 'week' | 'prepare' | 'rest';
export type Tone = 'red' | 'orange' | 'blue';

export const GROUPS: { id: Exclude<GroupId, 'rest'>; tone: Tone }[] = [
  { id: 'late', tone: 'red' },
  { id: 'today', tone: 'orange' },
  { id: 'week', tone: 'orange' },
  { id: 'prepare', tone: 'blue' },
];

const DAY_MS = 86_400_000;

/** Jours de calendrier (UTC), comme dueLine dans due-dates.service.ts. */
export function calendarDays(endsAt: string, now: number): number {
  return Math.floor(Date.parse(endsAt) / DAY_MS) - Math.floor(now / DAY_MS);
}

/** Date passee depuis peu : Stripe preleve encore la carte, le service la dit `paid`. */
const cardInProgress = (d: DueDate) =>
  !d.suspended && !d.closed && d.state === 'paid' && d.daysLeft !== null && d.daysLeft <= 0;

const FREEZES = [
  'dispute',
  'subscription_deleted',
  'stripe_unpaid',
  'trial_expired',
  'past_due_overdue',
  'refund',
  'mobile_money_unpaid',
  // Sans echeance suivie : le statut tient lieu de cause.
  'cancelled',
  'paused',
];
const freezeKey = (reason: string | null) =>
  reason && FREEZES.includes(reason) ? reason : 'unknown';

/** Ce qui garde le restaurant ferme meme sans la suspension, ou `null` s'il rouvre. */
export function remainingBlock(d: DueDate): string | null {
  if (d.freezeReason) return freezeKey(d.freezeReason);
  return d.state === 'late' && d.onTrial ? 'trial_expired' : null;
}

export function groupOf(d: DueDate): GroupId {
  // Suspendu par ATTABL : aucun paiement a demander, il n'encombre pas le matin.
  if (d.suspended) return 'rest';
  // Un paiement declare ne rouvre pas un restaurant ferme et n'efface pas un retard.
  if (d.state === 'late' || d.closed) return 'late';
  if (cardInProgress(d)) return 'week';
  if (d.daysLeft !== null && d.daysLeft < 0) return 'late';
  if (d.urgency === 'red' || d.action === 'confirm_payment') return 'today';
  if (d.urgency === 'orange') return 'week';
  if (d.urgency === 'notice') return 'prepare';
  return 'rest';
}

export const isUrgent = (d: DueDate) => ['late', 'today'].includes(groupOf(d));

/**
 * Bloque sans date passee (carte refusee, litige) : aucun nombre de jours a montrer.
 * `daysLeft` vaut 0 dans les 24 h qui SUIVENT la fin : c'est une date passee.
 */
const withoutCount = (d: DueDate) =>
  !d.suspended && groupOf(d) === 'late' && (d.daysLeft === null || d.daysLeft > 0);

export type DaysBlock =
  | { word: 'closed' | 'refused' | 'unpaid' | 'inProgress' | 'toCheck' | 'today' }
  | { label: 'left' | 'late' | 'ended'; days: number };

export function daysBlock(d: DueDate, now: number): DaysBlock {
  if (withoutCount(d)) {
    if (d.closed) return { word: 'closed' };
    return { word: d.autoRenews ? 'refused' : 'unpaid' };
  }
  if (cardInProgress(d)) return { word: 'inProgress' };
  if (!d.endsAt) return { word: 'toCheck' };
  const days = calendarDays(d.endsAt, now);
  if (days === 0) return { word: 'today' };
  // Un essai fini n'est pas une dette : pas de "retard".
  const label = days > 0 ? 'left' : d.onTrial ? 'ended' : 'late';
  return { label, days: Math.abs(days) };
}

const METHODS = ['cash', 'bank_transfer', 'mobile_money', 'orange_money', 'check', 'card'];
export const methodKey = (method: string | null) =>
  method && METHODS.includes(method) ? method : 'other';

/** L'etat detaille en mots. L'etat court et sa couleur : `Etat` dans espace/client.ts. */
export function statusOf(d: DueDate): {
  key: string;
  freeze?: string;
  method?: string;
} {
  if (d.suspended) {
    return { key: remainingBlock(d) ? 'suspendedFrozen' : 'suspended' };
  }
  if (d.action === 'confirm_payment') {
    return { key: d.closed ? 'closedDeclared' : 'omToConfirm' };
  }
  if (d.closed) {
    const reason = d.freezeReason ?? (d.onTrial ? 'trial_expired' : null);
    return { key: 'closed', freeze: freezeKey(reason) };
  }
  switch (d.state) {
    case 'late':
      return { key: d.autoRenews ? 'cardRefused' : 'unpaidOpen' };
    case 'awaiting_payment':
      return { key: 'awaited', method: methodKey(d.expectedMethod) };
    case 'to_chase':
      if (d.urgency === 'notice') return { key: 'toWarn' };
      return { key: d.onTrial ? 'trialEnding' : 'toRenew' };
    case 'unknown':
      return { key: 'unknown' };
    case 'trial':
      return { key: 'trial' };
    case 'paid':
      return cardInProgress(d) ? { key: 'cardInProgress' } : { key: 'upToDate' };
  }
}

/** La question du matin : est-ce paye ? `answer` se lit en gras, `rest` donne la date. */
export function paymentOf(
  d: DueDate,
  now: number,
): { answer: string; rest: { key: string; date?: string } | null } {
  if (d.freezeReason === 'dispute') return { answer: 'disputed', rest: { key: 'bankHold' } };
  if (d.state === 'unknown') return { answer: 'toCheck', rest: null };
  const date = d.endsAt;
  // Bloque sans date passee, ou paiement declare sans date connue.
  if (!date || d.daysLeft === null) return { answer: 'notPaid', rest: null };
  const past = d.state === 'late' || calendarDays(date, now) < 0;
  if (d.state === 'paid' && !past && !cardInProgress(d)) {
    return { answer: 'paidUntil', rest: { key: 'date', date } };
  }
  // Garde ouvert : la date est celle du paiement attendu, pas une fin d'abonnement.
  if (d.state === 'awaiting_payment' && d.action === 'renew') {
    return { answer: 'notPaid', rest: { key: 'expectedOn', date } };
  }
  if (withoutCount(d)) return { answer: 'notPaid', rest: null };
  if (cardInProgress(d)) return { answer: 'notPaid', rest: { key: 'debitOn', date } };
  // Un essai n'est pas une dette.
  if (d.onTrial && d.state !== 'awaiting_payment') {
    return past
      ? { answer: 'trialEnded', rest: { key: 'on', date } }
      : { answer: 'freeTrial', rest: { key: 'ends', date } };
  }
  return { answer: 'notPaid', rest: { key: past ? 'ended' : 'ends', date } };
}

export function actionKey(d: DueDate): string | null {
  if (d.action === 'lift_suspension') return remainingBlock(d) ? 'liftSuspension' : 'reactivate';
  if (d.action === 'renew' && d.state === 'awaiting_payment') return 'recordPayment';
  if (d.action === 'none') return null;
  return d.action;
}

export interface MainGesture {
  /** Cle de `dueDates.actions`. */
  key: string;
  gesture: Exclude<DueAction, 'none' | 'reopen'>;
}

/**
 * LE geste d'un restaurant, le meme partout dans la console. Un abonnement qui finit
 * bientot se garde ouvert ; une fois la date passee, on enregistre son paiement.
 * `tenant` porte la regle "peut rester ouvert", la meme que le serveur.
 */
export function mainGesture(
  d: DueDate,
  tenant: PlatformTenantRow | undefined,
  now: number,
): MainGesture | null {
  const key = actionKey(d);
  if (!key || d.action === 'none') return null;
  if (d.action === 'reopen') return { key, gesture: 'keep_open' };
  const soon = d.action === 'renew' && d.state === 'to_chase';
  if (soon && tenant && keepOpenRefusal(tenant, now) === null) {
    return { key: 'keep_open', gesture: 'keep_open' };
  }
  return { key, gesture: d.action };
}

/** Gels que la base refuse de lever par un paiement saisi ici. */
const NO_MANUAL_PAYMENT = ['dispute', 'stripe_unpaid'];
/** La duree la plus longue de "Garder ouvert" : au-dela, rien ne prolongerait. */
const LONGEST_KEEP_OPEN = 30;

/** Un paiement peut-il s'ecrire a la main ? Jamais une carte, jamais avant la suspension levee. */
export function canRecordPayment(
  d: DueDate,
  tenant: PlatformTenantRow | undefined,
  /** Faux : aucune echeance lue pour lui. Sans geste "Paiement", on ne propose rien. */
  followed = true,
): boolean {
  if (d.action === 'renew') return true;
  // Orange Money declare : le meme argent paierait deux periodes. On le confirme ou on le refuse d'abord.
  if (!followed || d.action === 'confirm_payment') return false;
  if (d.autoRenews || d.suspended || NO_MANUAL_PAYMENT.includes(d.freezeReason ?? '')) return false;
  return !(tenant?.subscription_status === 'frozen' && !tenant.freeze_reason);
}

/** Le mot du geste "garder ouvert", vrai aussi pour un restaurant deja ferme. */
export const keepOpenKey = (d: DueDate) => {
  if (d.action === 'reopen') return 'reopen';
  return d.closed ? 'reopenWaiting' : 'keep_open';
};

/** "Garder ouvert" : meme regle que le serveur, tant que cela prolonge quelque chose. */
export const canKeepOpen = (d: DueDate, tenant: PlatformTenantRow | undefined, now: number) =>
  !!tenant && keepOpenRefusal(tenant, now) === null && (d.daysLeft ?? 0) < LONGEST_KEEP_OPEN;

/** Pourquoi une ligne a suivre n'a pas de bouton. */
export function noActionKey(d: DueDate): string | null {
  if (cardInProgress(d)) return 'cardDebit';
  if (d.action !== 'none' || groupOf(d) !== 'late') return null;
  if (d.freezeReason === 'dispute') return 'dispute';
  return d.autoRenews || d.freezeReason === 'stripe_unpaid' ? 'card' : 'check';
}

/** Contenu de la partie repliee, etat par etat, les cas a verifier d'abord. */
export function restSummary(rest: DueDate[]): [string, number][] {
  const count = (state: DueDate['state']) =>
    rest.filter((d) => !d.suspended && d.state === state).length;
  const all: [string, number][] = [
    ['unknown', count('unknown')],
    ['awaiting_payment', count('awaiting_payment')],
    ['trial', count('trial')],
    ['paid', count('paid')],
    ['suspended', rest.filter((d) => d.suspended).length],
  ];
  return all.filter(([, n]) => n > 0);
}
