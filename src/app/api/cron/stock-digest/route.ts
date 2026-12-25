import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { sendDailyStockDigests } from '@/services/notification.service';

/**
 * Resume quotidien des produits sous leur seuil, a ceux qui gerent le stock.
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
    try {
      const result = await sendDailyStockDigests(new Date());
      // Un seul envoi rate suffit a marquer le passage en erreur dans le moniteur.
      const success = result.failed === 0;
      return NextResponse.json({ success, ...result }, { status: success ? 200 : 500 });
    } catch (error: unknown) {
      logger.error('stock-digest cron failed', error);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
  });
}
