import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { ServiceError } from '@/services/errors';
import {
  getClientIp,
  invitationPublicIpLimiter,
  invitationValidateLimiter,
} from '@/lib/rate-limit';
import { createInvitationService } from '@/services/invitation.service';
import { validateInvitationSchema } from '@/lib/validations/invitation.schema';
import { readInviteIntent } from '@/lib/auth/invite-intent';
import { hashInvitationToken } from '@/lib/invitation-token';

/**
 * POST /api/invitations/validate  { token? }
 *
 * Le jeton voyage dans le corps et non dans l'adresse: une adresse se retrouve dans
 * les journaux d'acces, l'historique et les en-tetes Referer.
 *
 * Read-only check used by the accept-invite page on mount. It NEVER creates an
 * account, sends an email, or runs plan enforcement - so it has its own
 * fail-open, token-keyed rate limiter and cannot drain the acceptance budget.
 *
 * Lot 4: sans jeton (retour du parcours Google, `?suite=google`), l'invitation
 * est relue par le cookie signe `attabl_invite` (identifiant + empreinte). La
 * reponse decrit l'invitation (restaurant, postes, prenom prevu, canal) pour
 * que l'employe sache ce qu'il accepte, et l'adresse de la session ouverte sur
 * cet appareil ("Connecte en tant que ... Ce n'est pas vous ?").
 */
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = validateInvitationSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json({ valid: false }, { status: 400 });
    }

    const token = parsed.data.token;
    const intent = token ? null : readInviteIntent(request);
    if (!token && !intent) {
      return NextResponse.json({ valid: false }, { status: 400 });
    }
    // Ce qui identifie l'invitation: le jeton, sinon le cookie signe.
    const lookup = token
      ? { kind: 'token' as const, token }
      : { kind: 'cookie' as const, tokenHash: intent?.tokenHash ?? '', id: intent?.invitationId };

    // Keyed by token (not IP): a single invitation gets its own budget, immune
    // to CGNAT / shared-wifi collisions. Sans jeton, la cle est l'invitation du
    // cookie, jamais une chaine vide partagee par tous (contre-audit v2, N3).
    // Fail-open: a Redis blip must not block a legitimate invitee.
    // Le jeton brut n'est jamais une cle Redis : son empreinte, plus une borne
    // par adresse IP (audit PR #550 M3).
    const limiterKey = token ? hashInvitationToken(token) : `invitation:${intent?.invitationId}`;
    const ipBudget = await invitationPublicIpLimiter.check(getClientIp(request));
    const { success: allowed } = await invitationValidateLimiter.check(limiterKey);
    if (!ipBudget.success || !allowed) {
      return NextResponse.json(
        { valid: false, error: 'Trop de requetes. Reessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const service = createInvitationService(createAdminClient());
    const invitation =
      lookup.kind === 'token'
        ? await service.validateToken(lookup.token)
        : await service.validateTokenHash(lookup.tokenHash, lookup.id);

    // Le cookie ne vaut que pour un lien (parcours Google).
    if (!token && invitation.canal !== 'lien') {
      return NextResponse.json({ valid: false }, { status: 404 });
    }

    const tenant = (invitation as { tenants?: { name?: string; logo_url?: string | null } })
      .tenants;

    // Adresse de la session deja ouverte sur l'appareil, lue cote serveur
    // (getUser, jamais getSession). Aucune session: null.
    let sessionEmail: string | null = null;
    try {
      const sessionClient = await createClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      sessionEmail = user?.email ?? null;
    } catch {
      sessionEmail = null;
    }

    return NextResponse.json({
      valid: true,
      canal: invitation.canal,
      firstName: invitation.prenom_prevu,
      postes: invitation.postes,
      restaurant: { name: tenant?.name ?? '', logoUrl: tenant?.logo_url ?? null },
      sessionEmail,
      viaCookie: !token,
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      // VALIDATION = expired invitation -> 410 so the page shows the expired state.
      if (error.code === 'VALIDATION') {
        return NextResponse.json({ valid: false, expired: true }, { status: 410 });
      }
      // NOT_FOUND = unknown / already-used token.
      return NextResponse.json({ valid: false }, { status: 404 });
    }
    logger.error('Invitation validate error', error);
    return NextResponse.json({ valid: false, error: 'Erreur serveur' }, { status: 500 });
  }
}
