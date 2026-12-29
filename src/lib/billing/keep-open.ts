import type { FreezeReason } from './freeze-reason';

/**
 * "Garder ouvert en attendant le paiement" (console plateforme): qui y a droit.
 *
 * Une seule regle pour l'ecran (montrer le bouton) et pour le serveur (accepter
 * le geste). Seuls un essai en cours et un essai termine se prolongent: tout
 * autre arret vient d'un paiement, d'un litige ou d'une decision de la
 * plateforme, et se regle ailleurs.
 */
export interface KeepOpenRow {
  subscription_status: string | null;
  is_active: boolean | null;
  freeze_reason: string | null;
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
  | 'not_trial';

const CARD_UNPAID: readonly string[] = [
  'stripe_unpaid',
  'past_due_overdue',
] satisfies FreezeReason[];

/** La raison du refus, ou `null` si le restaurant peut rester ouvert. */
export function keepOpenRefusal(row: KeepOpenRow): KeepOpenRefusal | null {
  if (row.deleted_at) return 'deleted';
  const status = row.subscription_status;
  // Un essai ferme sans gel ni date: ancienne suspension, la console le dit suspendu.
  if (row.suspended_at || (status === 'trial' && !row.is_active)) return 'suspended';
  const frozenFor = status === 'frozen' ? row.freeze_reason : null;
  if (frozenFor === 'dispute') return 'dispute';
  if (status === 'past_due' || (frozenFor && CARD_UNPAID.includes(frozenFor))) return 'card_unpaid';
  if (row.stripe_subscription_id) return 'card_subscription';
  if (status === 'active') return 'already_paid';
  if (status === 'trial' || frozenFor === 'trial_expired') return null;
  return 'not_trial';
}
