import { PLAN_TOTALS } from './pricing';

type ManualPlan = keyof typeof PLAN_TOTALS;

/**
 * Apercu de la periode qu'enregistrera `manual_activate_subscription`, pour
 * l'ecran de confirmation. Meme regle que la fonction SQL (et que
 * mm_apply_payment) :
 *   - essai en cours : debut a la fin de l'essai ;
 *   - meme formule : debut a la fin de la periode en cours ;
 *   - autre formule : debut maintenant.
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
  },
  plan: ManualPlan,
  months: number,
  now: Date,
): { start: Date; end: Date } {
  let start = now;
  const later = (iso: string) => {
    const d = new Date(iso);
    return d.getTime() > start.getTime() ? d : start;
  };
  if (current.status === 'trial' && current.trialEndsAt) {
    start = later(current.trialEndsAt);
  } else if (current.plan === plan && current.periodEnd) {
    start = later(current.periodEnd);
  }
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(
    Date.UTC(
      y,
      m,
      Math.min(start.getUTCDate(), lastDay),
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
    ),
  );
  return { start, end };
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
