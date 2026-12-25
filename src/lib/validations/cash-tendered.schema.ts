import { z } from 'zod';

/**
 * Somme remise par le client pour un versement en especes, en unites MINEURES
 * (migration 20261213140000). Information de recu : la monnaie rendue se
 * calcule (remis - montant), elle n'est jamais stockee.
 *
 * Une valeur invalide (non entiere, nulle, negative, au-dessus du plafond) est
 * ABANDONNEE, jamais un refus : un 400 bloquerait l'encaissement entier avant
 * la base, et l'outbox hors ligne ne le rejouerait pas. La base refait le
 * controle sur le montant reellement encaisse et ignore ce qui ne colle pas.
 * ponytail: plafond grossier (1 milliard d'unites mineures). La base applique
 * la meme borne (contrainte payments_cash_tendered_valide et record_tender) :
 * les deux valeurs doivent rester egales.
 */
export const CASH_TENDERED_MAX_MINOR = 1_000_000_000;

export const cashTenderedField = z
  .number()
  .int()
  .positive()
  .max(CASH_TENDERED_MAX_MINOR)
  .optional()
  .catch(undefined);

/**
 * Somme recue du client pour une vente envoyee plus tard, pourboire compris, en
 * unites mineures. Le serveur n'inscrit jamais plus : si les prix ont change
 * entre-temps, le reste demeure du. Invalide = abandonnee, comme ci-dessus.
 */
export const collectedAmountField = z
  .number()
  .int()
  .min(0)
  .max(CASH_TENDERED_MAX_MINOR)
  .optional()
  .catch(undefined);

/** La somme remise ne voyage que pour les especes. */
export function cashTenderedFor(
  method: string | null | undefined,
  cashTendered: number | null | undefined,
): number | null {
  return method === 'cash' && cashTendered != null ? cashTendered : null;
}
