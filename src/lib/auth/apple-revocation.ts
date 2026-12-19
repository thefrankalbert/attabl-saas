import { createPrivateKey, sign } from 'node:crypto';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';

/**
 * Revocation de l'autorisation "Se connecter avec Apple" (Apple 5.1.1(v)).
 *
 * Appelee juste avant l'effacement d'un compte lie a Apple: le code
 * d'autorisation tout frais de la reconfirmation est echange contre un
 * refresh_token (/auth/token), puis ce jeton est revoque (/auth/revoke).
 * Rien n'est stocke. Le client_secret est un JWT ES256 signe avec la cle .p8.
 *
 * Classement des erreurs (route: UNAUTHORIZED -> 403, INTERNAL -> 500):
 *   - invalid_grant sur /auth/token, ou `sub` d'un autre compte: UNAUTHORIZED;
 *   - tout le reste (config absente, invalid_client, 5xx, delai, reponse
 *     incomplete, revoke refuse): INTERNAL, journalise.
 * Ni code, ni client_secret, ni jeton dans les journaux ni dans `details`.
 */

const APPLE_ID = 'https://appleid.apple.com';
// Un seul budget de temps pour les deux appels Apple.
const TIMEOUT_MS = 8000;

interface AppleResponse {
  status: number;
  body: Record<string, unknown>;
}

function echec(raison: string, context: Record<string, unknown> = {}): ServiceError {
  logger.error(`Revocation Apple impossible: ${raison}`, undefined, context);
  return new ServiceError('Revocation Apple impossible', 'INTERNAL');
}

function clientSecret(teamId: string, keyId: string, privateKey: string, clientId: string) {
  const iat = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const input = `${part({ alg: 'ES256', kid: keyId })}.${part({
    iss: teamId,
    iat,
    exp: iat + 300,
    aud: APPLE_ID,
    sub: clientId,
  })}`;
  // La cle .p8 peut etre collee avec des "\n" echappes (variable d'environnement).
  const key = createPrivateKey(privateKey.replace(/\\n/g, '\n'));
  const signature = sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' });
  return `${input}.${signature.toString('base64url')}`;
}

async function postApple(
  path: string,
  params: Record<string, string>,
  signal: AbortSignal,
): Promise<AppleResponse> {
  const res = await fetch(`${APPLE_ID}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal,
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body: body && typeof body === 'object' ? body : {} };
}

/** Nom d'erreur Apple (ex. invalid_client) pour le journal, jamais autre chose. */
function nomErreur(body: Record<string, unknown>): string | undefined {
  const e = body.error;
  return typeof e === 'string' && /^[a-z_]{1,40}$/.test(e) ? e : undefined;
}

export async function revokeAppleAuthorization(input: {
  code: string;
  /** `identity.id` de chaque identite apple du compte (jamais `identity_id`). */
  expectedSubs: string[];
}): Promise<void> {
  const {
    APPLE_TEAM_ID: teamId,
    APPLE_SIGNIN_KEY_ID: keyId,
    APPLE_SIGNIN_PRIVATE_KEY: privateKey,
    APPLE_APP_CLIENT_ID: clientId,
  } = process.env;
  if (!teamId || !keyId || !privateKey || !clientId) throw echec('configuration absente');

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const secret = clientSecret(teamId, keyId, privateKey, clientId);
    const base = { client_id: clientId, client_secret: secret };

    const token = await postApple(
      '/auth/token',
      { ...base, code: input.code, grant_type: 'authorization_code' },
      signal,
    );
    if (token.status === 400 && nomErreur(token.body) === 'invalid_grant') {
      // Message fixe: ni code, ni jeton, ni corps. Aussi vrai d'un client_id qui n'est pas celui de l'app.
      logger.warn('Revocation Apple : code refuse (invalid_grant)');
      throw new ServiceError('Code Apple invalide ou expire', 'UNAUTHORIZED');
    }
    const { refresh_token: refreshToken, id_token: idToken } = token.body;
    if (token.status !== 200 || typeof refreshToken !== 'string' || typeof idToken !== 'string') {
      throw echec('echange du code refuse', {
        status: token.status,
        appleError: nomErreur(token.body),
      });
    }

    // Reponse directe d'Apple en TLS: la signature de l'id_token n'est pas verifiee.
    const { sub } = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
    if (!input.expectedSubs.includes(sub)) {
      logger.warn('Revocation Apple: le code appartient a un autre compte Apple');
      throw new ServiceError('Compte Apple different', 'UNAUTHORIZED');
    }

    const revoke = await postApple(
      '/auth/revoke',
      { ...base, token: refreshToken, token_type_hint: 'refresh_token' },
      signal,
    );
    if (revoke.status !== 200) {
      throw echec('revocation refusee', {
        status: revoke.status,
        appleError: nomErreur(revoke.body),
      });
    }
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    // Delai, reseau, cle illisible, id_token mal forme: le nom seul, pas le message.
    throw echec('erreur technique', { reason: err instanceof Error ? err.name : 'inconnue' });
  }
}
