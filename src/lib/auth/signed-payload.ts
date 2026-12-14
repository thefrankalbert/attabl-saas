import 'server-only';
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * Charge utile signee (HMAC-SHA256), avec date d'expiration.
 *
 * Sert aux jetons que le serveur emet et relit lui-meme (changement d'adresse,
 * marqueur de reinitialisation, appareil connu). La cle est DERIVEE du secret
 * serveur existant (voir `derivedKey`), combinee a une ETIQUETTE propre a chaque
 * usage: un jeton d'un usage ne vaut rien pour un autre. Leve si le secret manque (l'appelant decide du message d'erreur).
 */

function serviceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Missing signing secret');
  return key;
}

/**
 * S9 (audit securite 2026-12-04): la cle `service_role` n'est plus la cle de
 * signature elle-meme. On en DERIVE une cle dediee (HKDF-SHA256, etiquette
 * propre a cet usage): un HMAC fabrique avec la cle brute ne vaut plus rien
 * ici, et la cle de signature ne sert a rien d'autre. Aucune nouvelle
 * variable d'environnement: la derivation se refait a l'identique partout.
 */
const HKDF_INFO = 'attabl:signed-payload:hmac:v1';
function derivedKey(): Buffer {
  return Buffer.from(hkdfSync('sha256', serviceRoleKey(), '', HKDF_INFO, 32));
}

function sign(label: string, encodedPayload: string): Buffer {
  return createHmac('sha256', derivedKey()).update(`${label}${encodedPayload}`).digest();
}

/**
 * Transition. Les jetons emis AVANT ce changement sont signes avec la cle
 * brute. Contre-audit C5: la fenetre d'acceptation de l'ancienne signature
 * depend de la duree de vie du jeton, pas d'une date commune.
 *
 * - Cookie d'appareil connu (400 jours, appareil-connu.ts): ancienne
 *   signature acceptee jusqu'au 2027-01-13 (livraison du 2026-12-14 + 30
 *   jours; audit L2-B7, c'etait 2028). Le cookie ne prouve qu'un appareil deja
 *   verifie: un cookie ancien refuse redemande simplement la verification a
 *   la connexion suivante. L'appelant la passe explicitement a `verifyPayload`.
 */
export const LEGACY_SIGNATURE_ACCEPTED_UNTIL = Date.UTC(2027, 0, 13);
/**
 * - Tous les autres jetons (lien de changement d'adresse, 24 h ; marqueur de
 *   reinitialisation, 15 min): fenetre coupee a 2 jours apres la mise en
 *   production prevue. Si la livraison arrive plus tard, l'ancienne signature
 *   est simplement deja refusee: un lien emis juste avant doit etre redemande,
 *   rien de plus. C'est la valeur par defaut de `verifyPayload`.
 */
export const SHORT_LEGACY_SIGNATURE_ACCEPTED_UNTIL = Date.UTC(2026, 11, 9);
function signLegacy(label: string, encodedPayload: string): Buffer {
  return createHmac('sha256', serviceRoleKey()).update(`${label}${encodedPayload}`).digest();
}

function sameSignature(given: Buffer, expected: Buffer): boolean {
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signPayload(
  label: string,
  claims: Record<string, unknown>,
  ttlMs: number,
  now: number = Date.now(),
): string {
  const encoded = Buffer.from(JSON.stringify({ ...claims, exp: now + ttlMs })).toString(
    'base64url',
  );
  return `${encoded}.${sign(label, encoded).toString('base64url')}`;
}

/** Renvoie les revendications (sans `exp`) si signature et date sont bonnes, sinon null. */
export function verifyPayload(
  label: string,
  token: string,
  now: number = Date.now(),
  legacyAcceptedUntil: number = SHORT_LEGACY_SIGNATURE_ACCEPTED_UNTIL,
): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;

  const given = Buffer.from(signature, 'base64url');
  const valid =
    sameSignature(given, sign(label, encoded)) ||
    (now <= legacyAcceptedUntil && sameSignature(given, signLegacy(label, encoded)));
  if (!valid) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  const { exp, ...claims } = payload as Record<string, unknown>;
  if (typeof exp !== 'number' || exp < now) return null;
  return claims;
}
