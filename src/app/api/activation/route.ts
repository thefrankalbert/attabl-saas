import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { verifyOrigin } from '@/lib/csrf';
import { getClientIp, invitationAcceptLimiter, invitationPublicIpLimiter } from '@/lib/rate-limit';
import { activationSubmitSchema } from '@/lib/validations/platform-client.schema';
import {
  ACTIVATION_MARKER_COOKIE,
  ACTIVATION_MARKER_TTL_SECONDS,
  signActivationMarker,
} from '@/lib/auth/activation-token';
import { createPlatformClientService } from '@/services/platform-client.service';

/**
 * POST /api/activation { token }
 *
 * Clic "Continuer" sur /auth/activation (le jeton venait du fragment `#t=`).
 * L'ouverture de la page ne consomme rien: un antivirus d'e-mail qui "ouvre"
 * le lien ne le grille pas.
 *
 * Ordre: origine (CSRF), limites par IP puis par jeton (fail-closed), jeton
 * signe et nonce du compte, jeton Supabase `invite` fabrique ET consomme dans
 * la meme requete (`verifyOtp` pose la session en cookie), marqueur
 * d'activation pour la page de mot de passe, nonce efface, journal.
 *
 * Codes: LIEN_INVALIDE (faux ou expire, meme reponse), LIEN_REMPLACE,
 * DEJA_ACTIVE, RATE_LIMITED, INVALID, GENERIC.
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const ip = getClientIp(request);
    const ipCheck = await invitationPublicIpLimiter.check(`activation:${ip}`);
    // Ce limiteur est fail-OPEN dans rate-limit.ts (fichier protege): une panne
    // de Redis y rend `success: true` avec `limit: 0`, signature que seule une
    // panne produit (un vrai compteur porte sa limite, 120). La route la traite
    // comme un refus: les deux limites sont fermees en cas de panne.
    const ipDown = ipCheck.limit === 0 && process.env.NODE_ENV === 'production';
    if (!ipCheck.success || ipDown) {
      return NextResponse.json({ code: 'RATE_LIMITED' }, { status: 429 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ code: 'INVALID' }, { status: 400 });
    }
    const parsed = activationSubmitSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ code: 'INVALID' }, { status: 400 });

    const tokenKey = createHash('sha256').update(parsed.data.token).digest('hex').slice(0, 16);
    const { success: tokenAllowed } = await invitationAcceptLimiter.check(
      `activation:${tokenKey}:${ip}`,
    );
    if (!tokenAllowed) return NextResponse.json({ code: 'RATE_LIMITED' }, { status: 429 });

    const service = createPlatformClientService(createAdminClient());
    const prepared = await service.prepareActivation(parsed.data.token);
    if (!prepared.ok) {
      if (prepared.reason === 'ERREUR') {
        return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
      }
      const status = prepared.reason === 'DEJA_ACTIVE' ? 409 : 410;
      return NextResponse.json({ code: prepared.reason }, { status });
    }

    // Signe AVANT d'ouvrir la session: rien ne peut plus lever entre la
    // session posee et le marqueur (sinon gerant connecte sans marqueur).
    const marker = signActivationMarker(prepared.userId);

    // Client serveur @supabase/ssr: la session est posee en cookie.
    const supabase = await createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: prepared.tokenHash,
      type: 'invite',
    });
    if (verifyError) {
      logger.error('Activation client: verification du jeton invite en echec', {
        errorMessage: verifyError.message,
        errorCode: verifyError.code,
      });
      return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
    }

    const response = NextResponse.json({ next: '/reset-password?activation=1' });
    response.cookies.set(ACTIVATION_MARKER_COOKIE, marker, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: ACTIVATION_MARKER_TTL_SECONDS,
    });
    // Le compte est confirme et la session ouverte: un echec du nettoyage
    // (nonce, journal) ne doit pas laisser le gerant sans marqueur. Le nonce
    // reste alors en place, mais le compte confirme refuse tout rejeu.
    try {
      await service.finishActivation(prepared.userId, prepared.email);
    } catch (err) {
      logger.error('Activation client: nettoyage apres activation en echec', err, {
        userId: prepared.userId,
      });
    }
    return response;
  } catch (err) {
    logger.error('Activation client error', err);
    return NextResponse.json({ code: 'GENERIC' }, { status: 500 });
  }
}
