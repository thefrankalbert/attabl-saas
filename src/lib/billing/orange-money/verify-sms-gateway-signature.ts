import { createHmac, timingSafeEqual } from 'node:crypto';

/** Fenetre acceptee entre l'horodatage signe et la reception (anti-rejeu). */
export const SIGNATURE_MAX_AGE_SECONDS = 300;

/**
 * Signature de l'application SMS Gateway for Android :
 *   X-Timestamp = secondes Unix
 *   X-Signature = hex(HMAC-SHA256(secret, corps brut + X-Timestamp))
 * Comparaison en temps constant, horodatage borne dans les deux sens.
 */
export function verifySmsGatewaySignature(input: {
  secret: string;
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
  nowSeconds: number;
}): boolean {
  const { secret, rawBody, timestamp, signature, nowSeconds } = input;
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d{9,11}$/.test(timestamp) || !/^[0-9a-fA-F]{64}$/.test(signature)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_MAX_AGE_SECONDS) return false;

  const expected = createHmac('sha256', secret)
    .update(rawBody + timestamp)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
