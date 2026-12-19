import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { veillerBase } from '@/lib/veille-base';
import { createPushService } from '@/services/push.service';
import { createReminderService } from '@/services/reminders/reminder.service';

/**
 * Moteur de rappels, chaque minute (vercel.json). Une minute est la precision
 * promise: "prete depuis 3 min" part entre 3 et 4 min apres le passage a prete.
 * service_role: le moteur lit tous les restaurants (operation de plateforme),
 * chaque requete filtre ensuite par restaurant.
 */
export async function GET(request: Request) {
  // L'horaire doit rester identique a celui de vercel.json.
  return surveillerCron(request, 'reminders', CRON_JOBS['reminders'], () => executer(request));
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

    // Cette tache tourne chaque minute: elle porte aussi la veille de la base
    // (e-mail d'alerte si la base ne repond plus, panne du 17/12/2026).
    const veille = await veillerBase();
    if (veille.startsWith('panne')) {
      return NextResponse.json({ error: 'Base injoignable', veille }, { status: 503 });
    }

    const admin = createAdminClient();
    const report = await createReminderService(admin, {
      push: createPushService(admin),
    }).tick(new Date());
    return NextResponse.json(report);
  });
}
