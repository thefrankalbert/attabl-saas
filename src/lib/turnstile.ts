import { logger } from '@/lib/logger';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Turnstile est la premiere ligne de defense des pages de connexion et
 * d'inscription. En PRODUCTION, une cle manquante REFUSE la verification
 * (fail-closed, audit securite 2026-12-13 L2-B2/L4-B1) et journalise en
 * erreur: les deux cles sont definies sur Vercel Production (verifie le
 * 2026-12-14), donc ce refus ne se declenche que sur une vraie derive de
 * configuration, qu'il vaut mieux voir tout de suite qu'ignorer.
 * Hors production (dev, test, CI), l'absence de cle laisse passer.
 */
function isTurnstileBypassed(): boolean {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();

  if (!secret || !siteKey) {
    return process.env.NODE_ENV !== 'production';
  }

  if (process.env.NODE_ENV === 'development' && process.env.ALLOW_DEV_AUTH_BYPASS === 'true') {
    return true;
  }
  return false;
}

/** Hote ou le defi a ete resolu: doit etre le domaine de l'application (production Vercel seulement). */
function isHostnameAllowed(hostname: unknown): boolean {
  if (process.env.VERCEL_ENV !== 'production') return true;
  // Production: hostname absent ou domaine de l'application non configure = refus.
  const appDomain = process.env.NEXT_PUBLIC_APP_DOMAIN?.split(':')[0]?.trim().toLowerCase();
  if (!appDomain || typeof hostname !== 'string') return false;
  const h = hostname.toLowerCase();
  return h === appDomain || h.endsWith(`.${appDomain}`);
}

export async function verifyTurnstileToken(token: string, ip?: string): Promise<boolean> {
  if (isTurnstileBypassed()) return true;

  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    logger.error(
      "Turnstile: cle manquante en production, verification REFUSEE (protection anti-robot de la connexion et de l'inscription)",
    );
    return false;
  }
  if (!token.trim()) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.append('remoteip', ip);

  let res: Response;
  try {
    // Delai maximum: sans lui, un Cloudflare lent tient la connexion et
    // l'inscription jusqu'a la limite de la plateforme.
    res = await fetch(VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
  } catch {
    return false;
  }

  if (!res.ok) return false;

  const data = (await res.json()) as { success: boolean; hostname?: string };
  return data.success === true && isHostnameAllowed(data.hostname);
}
