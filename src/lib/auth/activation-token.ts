import { randomBytes } from 'node:crypto';
import { signPayload, verifyPayload } from './signed-payload';

/**
 * Activation d'un client cree par la console super admin.
 *
 * Un jeton signe, avec son ETIQUETTE (un jeton d'un usage ne vaut
 * rien pour un autre):
 *
 * Le jeton du lien (7 jours), envoye au gerant dans le FRAGMENT `#t=`. Il
 * porte le compte et un nonce; le nonce vit aussi dans `app_metadata` du
 * compte (non modifiable par l'utilisateur). Un renvoi change le nonce, donc
 * annule l'ancien lien, sans table.
 *
 * Apres la verification du lien, l'etat "mot de passe a definir" vit cote serveur
 * (`app_metadata.password_step`, voir password-step.ts), jamais dans un cookie.
 */

export const ACTIVATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_LABEL = 'attabl:activation-client:v1:';

export function newActivationNonce(): string {
  return randomBytes(16).toString('base64url');
}

export function signActivationToken(
  userId: string,
  nonce: string,
  now: number = Date.now(),
): string {
  return signPayload(TOKEN_LABEL, { userId, nonce }, ACTIVATION_TOKEN_TTL_MS, now);
}

/** Compte et nonce du lien, ou null si faux, altere ou expire (meme reponse). */
export function verifyActivationToken(
  token: string,
  now: number = Date.now(),
): { userId: string; nonce: string } | null {
  let claims: Record<string, unknown> | null;
  try {
    claims = verifyPayload(TOKEN_LABEL, token, now);
  } catch {
    return null;
  }
  if (!claims || typeof claims.userId !== 'string' || typeof claims.nonce !== 'string') {
    return null;
  }
  return { userId: claims.userId, nonce: claims.nonce };
}

/** Cle de `app_metadata` qui porte le nonce du lien en cours. */
export const ACTIVATION_NONCE_KEY = 'activation_nonce';

/**
 * Activation en attente: compte cree par la console (nonce pose) et adresse
 * pas encore confirmee. Un inscrit ordinaire non confirme n'a pas de nonce.
 */
export function isActivationPending(user: {
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
}): boolean {
  return typeof user.app_metadata?.[ACTIVATION_NONCE_KEY] === 'string' && !user.email_confirmed_at;
}
