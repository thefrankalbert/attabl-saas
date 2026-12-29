import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendDailyStockDigests } from '@/services/notification.service';
import { createEmailService } from '@/services/email.service';
import { platformAlertEmail, sendDueSummary } from '@/services/due-dates.service';

/**
 * Les deux resumes du matin (06:00 UTC) : aux restaurants, les produits sous leur
 * seuil ; a ATTABL, les abonnements a encaisser ou a relancer. L'un n'empeche
 * jamais l'autre de partir.
 * Bearer CRON_SECRET, comme les autres taches.
 */
export async function GET(request: Request) {
  // L'horaire doit rester identique a celui de vercel.json.
  return surveillerCron(request, 'stock-digest', CRON_JOBS['stock-digest'], () =>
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
    const now = new Date();
    let dueSummary: Awaited<ReturnType<typeof sendDueSummary>> = 'failed';
    try {
      dueSummary = await sendDueSummary(
        {
          admin: createAdminClient(),
          email: createEmailService(),
          to: platformAlertEmail(),
          appUrl: process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com',
        },
        now,
      );
    } catch (error: unknown) {
      logger.error('due dates summary failed', error);
    }
    try {
      const result = await sendDailyStockDigests(now);
      // Un seul envoi rate suffit a marquer le passage en erreur dans le moniteur.
      const success = result.failed === 0 && dueSummary !== 'failed';
      return NextResponse.json({ success, ...result, dueSummary }, { status: success ? 200 : 500 });
    } catch (error: unknown) {
      logger.error('stock-digest cron failed', error);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
  });
}
