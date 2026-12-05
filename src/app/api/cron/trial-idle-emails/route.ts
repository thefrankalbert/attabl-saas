import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { sendTrialIdleEmails } from '@/services/trigger-emails.service';
import { sendTrialEndReminders } from '@/services/trial-end-reminder.service';

/**
 * B104: relance des essais inactifs depuis 48 h, une fois par jour
 * (vercel.json). Calculee auparavant pendant une visite de l'administration,
 * elle partait a quelqu'un d'actif et jamais a un vrai inactif.
 * service_role: lecture de tous les restaurants en essai (operation de
 * plateforme), chaque ecriture vise ensuite un seul restaurant.
 *
 * Meme passage: rappels de fin d'essai a J-5 et J-2 (trial-end-reminder.service).
 */
export async function GET(request: Request) {
  // L'horaire doit rester identique a celui de vercel.json.
  return surveillerCron(request, 'trial-idle-emails', CRON_JOBS['trial-idle-emails'], () =>
    executer(request),
  );
}

async function executer(request: Request): Promise<Response> {
  return runApiRoute(request, async () => {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) {
      logger.error('CRON_SECRET is not configured');
      return NextResponse.json({ error: 'Service indisponible' }, { status: 503 });
    }
    if (!isCronAuthorized(request.headers.get('authorization'), cronSecret)) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }

    const supabase = createAdminClient();
    const now = new Date();
    // Deux travaux independants: la panne de l'un ne doit pas priver l'autre
    // (un rappel de fin d'essai ne depend pas de la relance d'inactivite).
    const [idle, reminders] = await Promise.allSettled([
      sendTrialIdleEmails(supabase, now),
      sendTrialEndReminders(supabase, now),
    ]);
    if (idle.status === 'fulfilled') logger.info('Trial idle emails', idle.value);
    else logger.error('Trial idle emails failed', idle.reason);
    if (reminders.status === 'fulfilled') logger.info('Trial end reminders', reminders.value);
    else logger.error('Trial end reminders failed', reminders.reason);
    if (idle.status === 'rejected' && reminders.status === 'rejected') {
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
    return NextResponse.json({
      ...(idle.status === 'fulfilled' ? idle.value : {}),
      reminders: reminders.status === 'fulfilled' ? reminders.value : null,
    });
  });
}
