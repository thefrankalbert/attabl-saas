import { z } from 'zod';
import {
  isValidPaymentReference,
  normalizePaymentReference,
  requiresPaymentReference,
} from '@/lib/payments/methods';

/**
 * Numero de reference de la transaction (ordre du proprietaire 2026-12-05).
 *
 * ATTABL n'execute aucun paiement : le mobile money se fait sur le telephone,
 * la carte sur le terminal du restaurant. La caisse choisit le moyen, puis
 * recopie la reference generee par le telephone ou le terminal. La base
 * (`record_tender`) refait les memes controles : ce schema donne un message
 * clair avant tout appel.
 */

export const PAYMENT_REFERENCE_REQUIRED_MESSAGE =
  'Entrez le numero de reference recu sur le telephone ou le terminal.';
export const PAYMENT_REFERENCE_INVALID_MESSAGE =
  'Numero de reference invalide : 4 a 64 caracteres, lettres, chiffres et - _ / .';
export const PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE = 'Choisissez d abord le moyen de paiement.';
export const PAYMENT_REFERENCE_USED_MESSAGE =
  'Ce numero de reference a deja servi pour un autre encaissement. Verifiez-le sur le telephone ou le terminal.';

/**
 * Code stable d'un refus de reference, traduit par la caisse (les messages
 * ci-dessus sont en francais : jamais colles tels quels dans un texte traduit).
 */
export type PaymentReferenceErrorCode =
  'reference_missing' | 'reference_invalid' | 'reference_used';

export function paymentReferenceErrorCode(message: string): PaymentReferenceErrorCode | null {
  if (message === PAYMENT_REFERENCE_REQUIRED_MESSAGE) return 'reference_missing';
  if (message === PAYMENT_REFERENCE_INVALID_MESSAGE) return 'reference_invalid';
  if (message === PAYMENT_REFERENCE_USED_MESSAGE) return 'reference_used';
  return null;
}

/**
 * Champ brut, optionnel. Borne large (la regle fine est dans
 * `paymentReferenceIssue`) pour ne jamais faire voyager une chaine enorme.
 */
export const paymentReferenceField = z.string().max(200).optional();

/**
 * Regle moyen / reference. Renvoie le message a afficher, ou null si tout va.
 * - aucune reference sans moyen ;
 * - especes : la reference est ignoree (jamais une erreur) ;
 * - tout autre moyen : reference obligatoire, au format de la base.
 */
export function paymentReferenceIssue(
  method: string | null | undefined,
  reference: string | null | undefined,
): string | null {
  const value = normalizePaymentReference(reference);
  if (!method) return value ? PAYMENT_REFERENCE_WITHOUT_METHOD_MESSAGE : null;
  if (!requiresPaymentReference(method)) return null;
  if (!value) return PAYMENT_REFERENCE_REQUIRED_MESSAGE;
  if (!isValidPaymentReference(value)) return PAYMENT_REFERENCE_INVALID_MESSAGE;
  return null;
}

/** Reference a transmettre a la base : nettoyee, ou null pour les especes. */
export function paymentReferenceFor(
  method: string,
  reference: string | null | undefined,
): string | null {
  if (!requiresPaymentReference(method)) return null;
  return normalizePaymentReference(reference) || null;
}
