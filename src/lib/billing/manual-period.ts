import { PLAN_TOTALS } from './pricing';

type ManualPlan = keyof typeof PLAN_TOTALS;

/**
 * Apercu de la periode qu'enregistrera `manual_activate_subscription`, pour
 * l'ecran de confirmation. Meme regle que `subscription_period_start` (SQL),
 * qui sert aussi a Orange Money :
 *   - essai en cours : debut a la fin de l'essai, ou au debut garde par
 *     l'attente s'il a ete prolonge en attendant le paiement ;
 *   - periode payee finie et service ouvert : debut garde par l'attente, sinon a
 *     cette fin ;
 *   - meme formule et service ouvert : debut a la fin de la periode en cours ;
 *   - sinon : debut maintenant ;
 *   - periode deja finie avec ce debut (attente plus longue que la duree
 *     payee) : debut maintenant, et `forgivenSince` le dit.
 * Fin : debut + N mois, jour du mois conserve (31 -> dernier jour du mois).
 * La fonction SQL reste la source de verite : la date exacte s'affiche apres
 * l'enregistrement.
 */
export function previewManualPeriod(
  current: {
    status: string | null;
    plan: string | null;
    periodEnd: string | null;
    trialEndsAt: string | null;
    /** Debut garde par l'attente de paiement en cours. */
    waitStart?: string | null;
    /** La fin de periode vient d'un paiement enregistre. */
    periodPaid?: boolean;
    /** Jour du mois sur lequel cette fin est calee. */
    anchorDay?: number | null;
  },
  plan: ManualPlan,
  months: number,
  now: Date,
): { start: Date; end: Date; forgivenSince: Date | null } {
  let start = now;
  const later = (iso: string) => {
    const d = new Date(iso);
    return d.getTime() > start.getTime() ? d : start;
  };
  if (current.status === 'trial') {
    if (current.trialEndsAt && new Date(current.trialEndsAt) > now) {
      start = new Date(current.waitStart ?? current.trialEndsAt);
    }
  } else if (
    current.status === 'active' &&
    (current.waitStart || current.periodPaid) &&
    current.periodEnd &&
    new Date(current.periodEnd) <= now
  ) {
    start = new Date(current.waitStart ?? current.periodEnd);
  } else if (
    current.plan === plan &&
    current.periodEnd &&
    (current.status === 'active' || current.status === 'past_due')
  ) {
    start = later(current.periodEnd);
  }
  const anchor =
    current.periodEnd && start.getTime() === Date.parse(current.periodEnd)
      ? current.anchorDay
      : null;
  const end = addMonths(start, months, anchor);
  // Comme en base : ce test-la ne regarde pas le jour d'ancrage.
  return addMonths(start, months) <= now
    ? { start: now, end: addMonths(now, months), forgivenSince: start }
    : { start, end, forgivenSince: null };
}

/** N mois plus tard, jour du mois conserve (31 -> dernier jour du mois). */
function addMonths(start: Date, months: number, anchorDay?: number | null): Date {
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      y,
      m,
      Math.min(anchorDay ?? start.getUTCDate(), lastDay),
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
    ),
  );
}

/**
 * Tarif catalogue de N mois, en FCFA (XOF et XAF ont la meme valeur). 12 mois
 * = tarif annuel. `null` en EUR ou USD : pas de tarif catalogue a comparer.
 */
export function expectedManualAmount(
  plan: ManualPlan,
  months: number,
  currency: string,
): number | null {
  if (currency !== 'XOF' && currency !== 'XAF') return null;
  return months === 12 ? PLAN_TOTALS[plan].yearly : PLAN_TOTALS[plan].monthly * months;
}

/** Montant en unites mineures (centimes pour EUR et USD) -> unites majeures. */
export function manualAmountMajor(amount: number, currency: string): number {
  return currency === 'EUR' || currency === 'USD' ? amount / 100 : amount;
}
