import { logger } from '@/lib/logger';

/** Code PostgREST de `.single()` quand aucune ligne ne correspond. */
const AUCUNE_LIGNE = 'PGRST116';

/**
 * Un evenement Stripe nomme un client qu'aucun restaurant ne possede (abonnement
 * de test, restaurant supprime): ce n'est pas une panne. Le webhook repond 200
 * pour que Stripe ne reessaie pas, et la trace reste dans les journaux Vercel
 * (info: pas d'alerte Sentry).
 *
 * Une lecture qui ECHOUE (reseau, base) n'est pas une absence: elle reste une
 * erreur, sinon une vraie panne passerait pour un client inconnu.
 */
export function journaliserTenantIntrouvable(
  message: string,
  contexte: Record<string, unknown>,
  erreur?: { code?: string } | null,
): void {
  if (erreur && erreur.code !== AUCUNE_LIGNE) {
    logger.error(`${message} (lecture en echec)`, erreur, contexte);
    return;
  }
  logger.info(message, contexte);
}
