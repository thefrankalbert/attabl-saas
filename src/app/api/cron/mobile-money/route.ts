import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { createEmailService } from '@/services/email.service';
import { createMobileMoneyRenewalService } from '@/services/mobile-money-renewal.service';

/**
 * Abonnements payes par Orange Money, chaque heure : rappels J-7/J-3/J0, gel
 * 3 jours apres l'echeance impayee, alertes a ATTABL (paiement sans SMS,
 * paiement a regarder, telephone muet). Bearer CRON_SECRET, comme les autres.
 */
export async function GET(request: Request) {
  // L'horaire doit rester identique a celui de vercel.json.
  return surveillerCron(request, 'mobile-money', CRON_JOBS['mobile-money'], () =>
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
    try {
      const result = await createMobileMoneyRenewalService(createAdminClient(), {
        email: createEmailService(),
        appUrl: process.env.NEXT_PUBLIC_APP_URL || 'https://attabl.com',
        alertEmail: process.env.MOBILE_MONEY_ALERT_EMAIL?.trim() || null,
      }).run(new Date());
      return NextResponse.json({ success: true, ...result });
    } catch (error: unknown) {
      logger.error('mobile_money cron failed', error);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
  });
}
