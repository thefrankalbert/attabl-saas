import { createHash, timingSafeEqual } from 'node:crypto';

/** Longueur minimale du code configure (openssl rand -hex 12 donne 24 caracteres). */
export const BETA_ACCESS_CODE_MIN_LENGTH = 16;

/**
 * Code d'acces des testeurs (lien partage dans le groupe : /beta/retours?code=...).
 * Compare les empreintes SHA-256 pour un temps constant, quelle que soit la longueur
 * du code envoye. Un code vide ne passe jamais.
 */
export function isBetaAccessCodeValid(received: string, expected: string): boolean {
  if (!received || !expected) return false;
  const a = createHash('sha256').update(received).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
