import { signPayload, verifyPayload } from './signed-payload';

/**
 * Cookie du parcours Google d'une invitation par lien (lot 4, conception A.3).
 *
 * Pose par POST /api/invitations/intent (origine verifiee, JSON exige), relu
 * par /auth/callback et /api/invitations/accept-link. Il porte l'identifiant
 * de l'invitation et l'EMPREINTE du jeton, jamais le jeton brut, et la date de
 * pose (`iat`) : seul un compte cree APRES cette date peut etre supprime par
 * "Annuler" (contre-audit v2, N2). 15 minutes, signe, httpOnly.
 */

export const INVITE_INTENT_COOKIE = 'attabl_invite';
export const INVITE_INTENT_TTL_SECONDS = 15 * 60;
const LABEL = 'attabl:invite-intent:v1:';

export interface InviteIntent {
  invitationId: string;
  tokenHash: string;
  /** Date de pose du cookie, en millisecondes. */
  iat: number;
}

export function signInviteIntent(
  invitationId: string,
  tokenHash: string,
  now: number = Date.now(),
): string {
  return signPayload(
    LABEL,
    { invitationId, tokenHash, iat: now },
    INVITE_INTENT_TTL_SECONDS * 1000,
    now,
  );
}

/** Revendications du cookie, ou null s'il est absent, falsifie ou expire. */
export function verifyInviteIntent(
  token: string | null | undefined,
  now: number = Date.now(),
): InviteIntent | null {
  if (!token) return null;
  let claims: Record<string, unknown> | null;
  try {
    // Usage neuf : aucune ancienne signature a accepter (fenetre fermee : 0).
    claims = verifyPayload(LABEL, token, now, 0);
  } catch {
    return null;
  }
  if (
    !claims ||
    typeof claims.invitationId !== 'string' ||
    typeof claims.tokenHash !== 'string' ||
    typeof claims.iat !== 'number'
  ) {
    return null;
  }
  return { invitationId: claims.invitationId, tokenHash: claims.tokenHash, iat: claims.iat };
}

export function inviteIntentCookieOptions(): {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: INVITE_INTENT_TTL_SECONDS,
  };
}

/** Lit le cookie dans l'en-tete Cookie d'une requete (routes et callback). */
export function readInviteIntent(request: Request, now: number = Date.now()): InviteIntent | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === INVITE_INTENT_COOKIE) {
      // Un cookie mal forme (`%E0%A4%A`) ne doit jamais faire echouer la requete
      // (audit PR #550 F5) : il vaut "pas de cookie".
      try {
        return verifyInviteIntent(decodeURIComponent(rest.join('=')), now);
      } catch {
        return null;
      }
    }
  }
  return null;
}
