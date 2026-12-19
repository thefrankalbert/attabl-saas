import { logger } from '@/lib/logger';

/**
 * Journalise une variable d'environnement d'envoi absente (cle VAPID, Resend,
 * adresse d'alerte). En production c'est une panne: `error` pour que Sentry
 * reveille quelqu'un. Ailleurs (local, preview) l'absence est normale: `warn`.
 */
export function journaliserConfigManquante(message: string, contexte?: Record<string, unknown>) {
  if (process.env.VERCEL_ENV === 'production') {
    logger.error(message, undefined, contexte);
  } else {
    logger.warn(message, contexte);
  }
}
