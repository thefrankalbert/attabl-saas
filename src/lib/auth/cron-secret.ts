import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * S9 (audit securite 2026-12-04): l'en-tete `Authorization` d'un cron est
 * compare au secret en TEMPS CONSTANT, comme les autres secrets du depot (QR,
 * webhook Resend, jetons signes). Les deux cotes sont d'abord ramenes a une
 * empreinte SHA-256 de longueur fixe: `timingSafeEqual` exige deux tampons de
 * meme longueur, et comparer les longueurs d'abord dirait celle du secret.
 *
 * Le secret absent n'est PAS traite ici: chaque route repond 503 avant.
 */
export function isCronAuthorized(authorization: string | null, cronSecret: string): boolean {
  const expected = createHash('sha256').update(`Bearer ${cronSecret}`).digest();
  const given = createHash('sha256')
    .update(authorization ?? '')
    .digest();
  return timingSafeEqual(given, expected);
}
