import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { runApiRoute } from '@/lib/api-route-context';
import { surveillerCron } from '@/lib/cron-monitor';
import { CRON_JOBS } from '@/lib/cron-jobs';
import { createStockVerificationService } from '@/services/stock-verification.service';

/**
 * Verificateur de nuit du stock : ecarts stock / registre, ventes jamais
 * deduites (qu'il deduit quand c'est sur), annulations sans remise en stock.
 * Bearer CRON_SECRET, comme les autres taches.
 */
export async function GET(request: Request) {
  // L'horaire doit rester identique a celui de vercel.json.
  return surveillerCron(request, 'stock-verification', CRON_JOBS['stock-verification'], () =>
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
      const result = await createStockVerificationService(createAdminClient()).run(new Date());
      return NextResponse.json({ success: true, ...result });
    } catch (error: unknown) {
      logger.error('stock-verification cron failed', error);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
  });
}
