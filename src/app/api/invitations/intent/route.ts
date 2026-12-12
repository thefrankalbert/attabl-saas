import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import {
  getClientIp,
  invitationPublicIpLimiter,
  invitationValidateLimiter,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { requireJson } from '@/lib/require-json';
import { createInvitationService } from '@/services/invitation.service';
import { inviteIntentSchema } from '@/lib/validations/invitation.schema';
import { hashInvitationToken } from '@/lib/invitation-token';
import {
  INVITE_INTENT_COOKIE,
  inviteIntentCookieOptions,
  signInviteIntent,
} from '@/lib/auth/invite-intent';

/**
 * POST /api/invitations/intent  { token }
 *
 * Avant "Continuer avec Google" (lot 4, conception A.3) : pose le cookie
 * signe `attabl_invite` (identifiant de l'invitation, EMPREINTE du jeton, date
 * de pose ; jamais le jeton brut), httpOnly, 15 minutes. Au retour de Google,
 * le callback envoie un compte NEUF vers l'ecran de confirmation au lieu de
 * lui creer un restaurant.
 *
 * Correction H3 : origine verifiee ET corps JSON exige, donc un site tiers ne
 * peut pas poser ce cookie par un formulaire auto-poste. Rien n'est accepte
 * ici : l'acceptation demande un clic sur un ecran qui montre le restaurant,
 * les postes et le compte.
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;
    const typeErr = requireJson(request);
    if (typeErr) return typeErr;

    const body: unknown = await request.json().catch(() => null);
    const parsed = inviteIntentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Donnees invalides' }, { status: 400 });
    }

    // Cle = EMPREINTE du jeton, jamais le jeton brut (il ne doit pas etre ecrit
    // chez Upstash), plus une borne par adresse IP (audit PR #550 M3).
    const tokenHash = hashInvitationToken(parsed.data.token);
    const ipBudget = await invitationPublicIpLimiter.check(getClientIp(request));
    const { success: allowed } = await invitationValidateLimiter.check(tokenHash);
    if (!ipBudget.success || !allowed) {
      return NextResponse.json(
        { error: 'Trop de requêtes. Réessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const invitation =
      await createInvitationService(createAdminClient()).validateTokenHash(tokenHash);
    if (invitation.canal !== 'lien') {
      return NextResponse.json({ error: 'Invitation introuvable' }, { status: 404 });
    }

    const response = NextResponse.json({ success: true });
    response.cookies.set(
      INVITE_INTENT_COOKIE,
      signInviteIntent(invitation.id, tokenHash),
      inviteIntentCookieOptions(),
    );
    return response;
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.code === 'VALIDATION') {
        return NextResponse.json({ error: error.message, expired: true }, { status: 410 });
      }
      return NextResponse.json({ error: 'Invitation introuvable' }, { status: 404 });
    }
    logger.error('Invitation intent error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

/**
 * DELETE /api/invitations/intent : efface le cookie (ouverture de /signup).
 * Ne fait rien d'autre : aucun compte n'est touche.
 */
export async function DELETE(request: Request) {
  const originErr = verifyOrigin(request);
  if (originErr) return originErr;
  const { success: allowed } = await invitationValidateLimiter.check(
    `intent-clear:${getClientIp(request)}`,
  );
  if (!allowed) {
    return NextResponse.json(
      { error: 'Trop de requêtes. Réessayez plus tard.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }
  const response = NextResponse.json({ success: true });
  response.cookies.set(INVITE_INTENT_COOKIE, '', { ...inviteIntentCookieOptions(), maxAge: 0 });
  return response;
}
