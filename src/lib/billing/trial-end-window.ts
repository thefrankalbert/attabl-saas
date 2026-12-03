import { FREEZE_REASONS } from './freeze-reason';

/**
 * Fin d'essai sans abonnement: ce que le proprietaire garde apres le gel
 * (decision du proprietaire, 2026-12-03).
 *
 * Pendant au moins 3 jours apres le gel, il peut encore PAYER (la page
 * abonnement reste ouverte, comme toujours) et EXPORTER ses commandes et sa
 * carte depuis cette meme page. La carte publique reste visible sans commande
 * possible (`storefront-access.ts`, 7 jours apres la fin de l'essai: plus large).
 *
 * Le gel n'a pas de date en base: le cron `freeze-expired-trials` le pose au
 * premier passage quotidien qui suit `trial_ends_at + 12 h`, donc au plus tard
 * 36 h apres la fin de l'essai. La fenetre se calcule sur `trial_ends_at` en
 * prenant ce pire cas: le proprietaire a toujours ses 3 jours pleins apres le
 * gel, jamais moins (entre 3 et 4 jours selon l'heure du passage).
 */

/** Delai entre `trial_ends_at` et le gel (la cuisine finit les commandes en cours). */
export const TRIAL_FREEZE_DELAY_HOURS = 12;

/** Le cron de gel passe une fois par jour (vercel.json, "0 2 * * *"). */
const FREEZE_CRON_PERIOD_HOURS = 24;

/** Jours pendant lesquels le proprietaire peut encore exporter apres le gel. */
export const EXPORT_DAYS_AFTER_FREEZE = 3;

const HOUR_MS = 60 * 60 * 1000;

export interface TrialEndRow {
  subscription_status?: string | null;
  trial_ends_at?: string | null;
  freeze_reason?: string | null;
}

/**
 * Fin de la fenetre d'export (ISO), ou `null` si l'export n'est pas ouvert:
 * seulement un essai termine (gele pour cette cause, ou pas encore gele par le
 * cron), et seulement dans la fenetre. Un gel d'une autre cause (impaye,
 * litige, remboursement...) n'ouvre rien: ce n'est pas une fin d'essai.
 */
export function trialExportOpenUntil(row: TrialEndRow, now: number = Date.now()): string | null {
  const endedTrial =
    row.subscription_status === 'trial' ||
    (row.subscription_status === 'frozen' && row.freeze_reason === FREEZE_REASONS.TRIAL_EXPIRED);
  if (!endedTrial || !row.trial_ends_at) return null;
  const trialEnd = Date.parse(row.trial_ends_at);
  if (!Number.isFinite(trialEnd) || now < trialEnd) return null;
  const end =
    trialEnd +
    (TRIAL_FREEZE_DELAY_HOURS + FREEZE_CRON_PERIOD_HOURS + EXPORT_DAYS_AFTER_FREEZE * 24) * HOUR_MS;
  return now < end ? new Date(end).toISOString() : null;
}
