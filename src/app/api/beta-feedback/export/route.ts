import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { isCronAuthorized } from '@/lib/auth/cron-secret';
import { betaFeedbackExportLimiter, getClientIp } from '@/lib/rate-limit';
import { runApiRoute } from '@/lib/api-route-context';
import { createBetaFeedbackService } from '@/services/beta-feedback.service';

/**
 * Export des retours de la beta vers l'atelier local (script launchd du Mac de Frank).
 *
 * - GET  : les retours encore "nouveau", sans numero WhatsApp (lecture seule).
 * - POST : accuse de reception { ids } apres ecriture des fiches ; ces retours passent
 *          "en cours" et ne seront plus jamais renvoyes.
 *
 * Deux temps, pas un : si le script tombe entre la lecture et l'ecriture, rien n'est
 * perdu (le retour reste "nouveau" et revient au passage suivant ; la fiche, nommee
 * par l'id, n'est pas ecrite deux fois).
 *
 * Ordre : limite de debit -> jeton (temps constant) -> zod -> service. Le jeton est
 * dedie (BETA_FEEDBACK_EXPORT_TOKEN, 32 caracteres au moins), sans aucun autre droit : la cle service_role
 * reste sur le serveur. Sans jeton configure, la route est fermee (503).
 */

const MAX_PAR_PASSAGE = 100;
/** Un jeton plus court est traite comme absent (openssl rand -hex 32 en donne 64). */
const LONGUEUR_MIN_JETON = 32;

const ackSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(MAX_PAR_PASSAGE),
});

type Garde = { ok: true } | { ok: false; response: NextResponse };

async function garder(request: Request): Promise<Garde> {
  const { success } = await betaFeedbackExportLimiter.check(getClientIp(request));
  if (!success) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Trop de requetes' }, { status: 429 }),
    };
  }
  const token = process.env.BETA_FEEDBACK_EXPORT_TOKEN;
  if (!token || token.length < LONGUEUR_MIN_JETON) {
    logger.error('BETA_FEEDBACK_EXPORT_TOKEN is missing or too short');
    return {
      ok: false,
      response: NextResponse.json({ error: 'Service indisponible' }, { status: 503 }),
    };
  }
  if (!isCronAuthorized(request.headers.get('authorization'), token)) {
    logger.warn('Beta feedback export: unauthorized');
    return { ok: false, response: NextResponse.json({ error: 'Non autorise' }, { status: 401 }) };
  }
  return { ok: true };
}

export async function GET(request: Request): Promise<Response> {
  return runApiRoute(request, async () => {
    const garde = await garder(request);
    if (!garde.ok) return garde.response;
    try {
      const retours =
        await createBetaFeedbackService(createAdminClient()).listForExport(MAX_PAR_PASSAGE);
      logger.info('Beta feedback export: listed', { count: retours.length });
      return NextResponse.json({ retours }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (err) {
      logger.error('Beta feedback export: list failed', undefined, {
        name: err instanceof Error ? err.name : typeof err,
      });
      return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
    }
  });
}

export async function POST(request: Request): Promise<Response> {
  return runApiRoute(request, async () => {
    const garde = await garder(request);
    if (!garde.ok) return garde.response;
    const parsed = ackSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Donnees invalides' }, { status: 400 });
    }
    try {
      const marques = await createBetaFeedbackService(createAdminClient()).markExported(
        parsed.data.ids,
      );
      logger.info('Beta feedback export: acknowledged', {
        requested: parsed.data.ids.length,
        marked: marques,
      });
      return NextResponse.json({ marques });
    } catch (err) {
      logger.error('Beta feedback export: ack failed', undefined, {
        name: err instanceof Error ? err.name : typeof err,
      });
      return NextResponse.json({ error: 'Erreur interne' }, { status: 500 });
    }
  });
}
