import { logger } from '@/lib/logger';
import { cleCompte, loginAppareilLimiter, loginCompteLimiter } from '@/lib/rate-limit';
import { estAdresseConnue } from './appareil-connu';

/**
 * Decision de la limite PAR COMPTE de /api/login (test d'intrusion super
 * administrateur, H1). Le deverrouillage de l'ecran ne l'utilise PAS: il a ses
 * propres limiteurs (unlockSessionLimiter, unlockCompteLimiter).
 *
 * Elle est prise AVANT tout appel a Supabase. C'est le point: decider apres
 * avoir teste le mot de passe fait de la reponse (cookies poses, delai, code
 * HTTP) un oracle de mot de passe pour qui n'a plus de budget.
 *
 * - Budget du compte disponible: la connexion suit son cours.
 * - Budget epuise et aucune marque de CETTE adresse dans le cookie d'appareil:
 *   refus immediat, aucun mot de passe teste.
 * - Budget epuise et marque presente: budget d'appareil de 10 par heure, cle =
 *   le compte seul (une cle liee au cookie se remettrait a zero en copiant le
 *   cookie, V2-M1).
 */
export type DecisionCompte =
  { autorise: true } | { autorise: false; motif: 'restreint' | 'appareil'; reset: number };

/**
 * Apres une connexion REUSSIE (mot de passe juste): remet a zero le budget du
 * compte et celui de l'appareil. Le budget est consomme AVANT Supabase (c'est
 * ce qui borne les rafales), donc sans cette remise une connexion reussie
 * coutait un essai et un utilisateur honnete finissait refuse. Les echecs ne
 * remettent rien a zero: ils epuisent toujours le budget.
 */
export async function remettreAZeroCompte(email: string): Promise<void> {
  const cle = cleCompte(email);
  await Promise.all([
    loginCompteLimiter.resetUsedTokens(cle),
    loginAppareilLimiter.resetUsedTokens(cle),
  ]);
}

export async function decisionCompte(
  email: string,
  cookieAppareil: string | undefined,
): Promise<DecisionCompte> {
  const cle = cleCompte(email);
  const etat = await loginCompteLimiter.check(cle);
  if (etat.success) return { autorise: true };

  // Secret de signature manquant: appareil inconnu, jamais une exception qui
  // laisserait passer la requete avant la decision.
  let marque = false;
  try {
    marque = estAdresseConnue(cookieAppareil, cle);
  } catch (err) {
    logger.warn('Login limit: device cookie unreadable, treated as unknown device', {
      error: String(err),
    });
  }
  if (!marque) return { autorise: false, motif: 'restreint', reset: etat.reset };

  const appareil = await loginAppareilLimiter.check(cle);
  if (appareil.success) return { autorise: true };
  return { autorise: false, motif: 'appareil', reset: appareil.reset };
}
