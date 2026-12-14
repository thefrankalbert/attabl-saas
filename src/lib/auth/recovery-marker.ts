import { signPayload, verifyPayload } from './signed-payload';

/**
 * Marqueur de session de reinitialisation (A-06).
 *
 * Pose en cookie httpOnly par /auth/callback UNIQUEMENT apres la verification
 * d'un jeton de recuperation. Le changement de mot de passe par la page de
 * reinitialisation n'est accepte que si ce marqueur existe, correspond a la
 * session courante, et n'a pas expire: une session ordinaire (connexion par mot
 * de passe, OAuth) ne suffit plus a changer le mot de passe par ce chemin.
 */

export const RECOVERY_MARKER_COOKIE = 'attabl_recovery';
/**
 * Dure autant que la session (7 jours, comme le refresh): le marqueur ne tombe pas
 * tout seul avant le changement de mot de passe. Il est efface par un changement
 * reussi ou par la deconnexion.
 */
export const RECOVERY_MARKER_TTL_SECONDS = 7 * 24 * 60 * 60;
const LABEL = 'attabl:recovery-marker:v1:';

export function signRecoveryMarker(userId: string, now: number = Date.now()): string {
  return signPayload(LABEL, { userId }, RECOVERY_MARKER_TTL_SECONDS * 1000, now);
}

/** Renvoie l'identifiant du compte du marqueur, ou null s'il est invalide ou expire. */
export function verifyRecoveryMarker(token: string, now: number = Date.now()): string | null {
  let claims: Record<string, unknown> | null;
  try {
    claims = verifyPayload(LABEL, token, now);
  } catch {
    return null;
  }
  return claims && typeof claims.userId === 'string' ? claims.userId : null;
}

/**
 * Compte pour lequel ce marqueur a ete signe, EXPIRATION IGNOREE (signature seule).
 * Sert a la garde: un marqueur expire sur une session encore vivante ne libere
 * pas l'acces, la personne doit redemander un lien.
 */
export function recoveryMarkerOwner(token: string): string | null {
  try {
    const claims = verifyPayload(LABEL, token, 0);
    return claims && typeof claims.userId === 'string' ? claims.userId : null;
  } catch {
    return null;
  }
}

/** Domaine du cookie: la racine en production, pour que les sous-domaines des restaurants le voient. */
function recoveryCookieDomain(): string | undefined {
  return process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_APP_DOMAIN
    ? `.${process.env.NEXT_PUBLIC_APP_DOMAIN}`
    : undefined;
}

/**
 * Options du cookie du marqueur. Meme domaine racine que la session Supabase:
 * le marqueur doit etre lu par les pages d'un restaurant (sous-domaine), qui
 * renvoient vers /reset-password tant que le mot de passe n'a pas ete change.
 */
export function recoveryMarkerCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    // Pas de maxAge: cookie de session, la validite est portee par la signature.
    domain: recoveryCookieDomain(),
  };
}

type CookieDeleter = {
  delete: {
    (name: string): unknown;
    (options: { name: string; path: string; domain: string }): unknown;
  };
};

/** Efface un cookie de marqueur, y compris la copie posee sur le domaine racine. */
export function clearMarkerCookie(store: CookieDeleter, name: string): void {
  store.delete(name);
  const domain = recoveryCookieDomain();
  if (domain) store.delete({ name, path: '/', domain });
}

export function clearRecoveryMarker(store: CookieDeleter): void {
  clearMarkerCookie(store, RECOVERY_MARKER_COOKIE);
}
