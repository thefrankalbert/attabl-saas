import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * Chiffrement du solde Orange Money d'ATTABL (AES-256-GCM, module standard
 * node:crypto). La cle (32 octets, base64) vit dans MOBILE_MONEY_BALANCE_KEY,
 * jamais en base : une fuite de la base ne donne pas le solde. Format stocke :
 * "v1.<iv>.<tag>.<texte chiffre>" en base64url.
 */

const PREFIX = 'v1';

function key(): Buffer | null {
  const raw = process.env.MOBILE_MONEY_BALANCE_KEY?.trim();
  if (!raw) return null;
  const buf = Buffer.from(raw, 'base64');
  return buf.length === 32 ? buf : null;
}

export function isBalanceKeyConfigured(): boolean {
  return key() !== null;
}

/** Solde en centimes de FCFA -> texte chiffre, ou null sans cle valide. */
export function encryptBalance(cents: number): string | null {
  const k = key();
  if (!k) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv, { authTagLength: 16 });
  const data = Buffer.concat([cipher.update(String(cents), 'utf8'), cipher.final()]);
  return [PREFIX, iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

/**
 * Empreinte du solde lu dans un SMS (HMAC-SHA256, meme cle) : permet de voir
 * que deux SMS d'un meme numero annoncent des soldes differents sans jamais
 * stocker le solde. Null sans cle valide ou sans solde.
 */
export function balanceFingerprint(cents: number | null): string | null {
  const k = key();
  if (!k || cents === null) return null;
  return createHmac('sha256', k).update(`solde:${cents}`).digest('base64url');
}

/** Texte chiffre -> centimes, ou null (cle absente, texte altere ou illisible). */
export function decryptBalance(stored: string | null | undefined): number | null {
  const k = key();
  if (!k || !stored) return null;
  const [prefix, iv, tag, data] = stored.split('.');
  if (prefix !== PREFIX || !iv || !tag || !data) return null;
  try {
    const authTag = Buffer.from(tag, 'base64url');
    // Etiquette de 16 octets exigee : une etiquette courte affaiblirait GCM.
    if (authTag.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'), {
      authTagLength: 16,
    });
    decipher.setAuthTag(authTag);
    const text = Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    const cents = Number(text);
    return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}
