import type { FreezeReason } from './freeze-reason';

/**
 * "Garder ouvert en attendant le paiement" (console plateforme): qui y a droit.
 *
 * Une seule regle pour l'ecran (montrer le bouton) et pour le serveur (accepter
 * le geste), la meme que `keep_subscription_open` (SQL). Un essai, en cours ou
 * termine, et une periode payee hors carte qui finit, vient de finir ou a ete
 * coupee faute de renouvellement: tout autre arret vient d'un litige, d'une
 * facture carte ou d'une decision de la plateforme, et se regle ailleurs.
 */

/** Avant cela, le renouvellement n'est pas encore a attendre. */
const RENEWAL_NOTICE_MS = 7 * 24 * 60 * 60 * 1000;

export interface KeepOpenRow {
  subscription_status: string | null;
  is_active: boolean | null;
  freeze_reason: string | null;
  subscription_current_period_end: string | null;
  stripe_subscription_id: string | null;
  suspended_at: string | null;
  deleted_at: string | null;
}

export type KeepOpenRefusal =
  | 'deleted'
  | 'suspended'
  | 'dispute'
  | 'card_unpaid'
  | 'card_subscription'
  | 'already_paid'
  | 'nothing_to_wait';

const CARD_UNPAID: readonly string[] = [
  'stripe_unpaid',
  'past_due_overdue',
] satisfies FreezeReason[];

/** La raison du refus, ou `null` si le restaurant peut rester ouvert. */
export function keepOpenRefusal(row: KeepOpenRow, now: number): KeepOpenRefusal | null {
  if (row.deleted_at) return 'deleted';
  const status = row.subscription_status;
  // Un essai ferme sans gel ni date: ancienne suspension, la console le dit suspendu.
  if (row.suspended_at || (status === 'trial' && !row.is_active)) return 'suspended';
  const frozenFor = status === 'frozen' ? row.freeze_reason : null;
  if (frozenFor === 'dispute') return 'dispute';
  if (status === 'past_due' || (frozenFor && CARD_UNPAID.includes(frozenFor))) return 'card_unpaid';
  if (row.stripe_subscription_id) return 'card_subscription';
  const paidEnd = row.subscription_current_period_end;
  if (status === 'active') {
    if (!row.is_active) return 'suspended';
    return paidEnd && Date.parse(paidEnd) <= now + RENEWAL_NOTICE_MS ? null : 'already_paid';
  }
  if (frozenFor === 'mobile_money_unpaid' && paidEnd) return null;
  if ((status === 'trial' && !row.freeze_reason) || frozenFor === 'trial_expired') return null;
  return 'nothing_to_wait';
}
