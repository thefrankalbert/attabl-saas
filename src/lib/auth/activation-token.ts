import { randomBytes } from 'node:crypto';
import { signPayload, verifyPayload } from './signed-payload';

/**
 * Activation d'un client cree par la console super admin.
 *
 * Deux jetons signes, chacun avec son ETIQUETTE (un jeton d'un usage ne vaut
 * rien pour un autre, y compris pour le marqueur de reinitialisation):
 *
 * 1. Le jeton du lien (7 jours), envoye au gerant dans le FRAGMENT `#t=`. Il
 *    porte le compte et un nonce; le nonce vit aussi dans `app_metadata` du
 *    compte (non modifiable par l'utilisateur). Un renvoi change le nonce, donc
 *    annule l'ancien lien, sans table.
 * 2. Le marqueur d'activation (15 min), pose en cookie httpOnly par
 *    POST /api/activation apres la verification du lien. Il autorise la page
 *    de mot de passe SANS retaper l'adresse (decision D3): seul un super
 *    administrateur aal2 peut fabriquer un lien d'activation.
 */

export const ACTIVATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_LABEL = 'attabl:activation-client:v1:';

export const ACTIVATION_MARKER_COOKIE = 'attabl_activation';
/** Comme le marqueur de recuperation: dure autant que la session (7 jours), cookie de session. */
export const ACTIVATION_MARKER_TTL_SECONDS = 7 * 24 * 60 * 60;
const MARKER_LABEL = 'attabl:activation-marker:v1:';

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

export function signActivationMarker(userId: string, now: number = Date.now()): string {
  return signPayload(MARKER_LABEL, { userId }, ACTIVATION_MARKER_TTL_SECONDS * 1000, now);
}

/** Identifiant du compte du marqueur, ou null s'il est invalide ou expire. */
export function verifyActivationMarker(token: string, now: number = Date.now()): string | null {
  let claims: Record<string, unknown> | null;
  try {
    claims = verifyPayload(MARKER_LABEL, token, now);
  } catch {
    return null;
  }
  return claims && typeof claims.userId === 'string' ? claims.userId : null;
}

/** Compte du marqueur, EXPIRATION IGNOREE (signature seule): voir `recoveryMarkerOwner`. */
export function activationMarkerOwner(token: string): string | null {
  try {
    const claims = verifyPayload(MARKER_LABEL, token, 0);
    return claims && typeof claims.userId === 'string' ? claims.userId : null;
  } catch {
    return null;
  }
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
