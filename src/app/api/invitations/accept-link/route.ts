import {
  pendingPasswordStep,
  PASSWORD_RESET_REQUIRED_CODE,
  PASSWORD_RESET_REQUIRED_MESSAGE,
} from '@/lib/auth/password-step';
import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { invitationAcceptLimiter, getClientIp } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { requireJson } from '@/lib/require-json';
import { createInvitationService } from '@/services/invitation.service';
import { createInvitationLinkService } from '@/services/invitation-link.service';
import { createAuditService } from '@/services/audit.service';
import { acceptLinkSchema } from '@/lib/validations/invitation.schema';
import { hashInvitationToken } from '@/lib/invitation-token';
import { tenantLockResponse } from '@/lib/billing/tenant-lock-response';
import { assertTenantAcceptsMember } from '@/lib/auth/invitation-acceptance-guard';
import {
  INVITE_INTENT_COOKIE,
  inviteIntentCookieOptions,
  readInviteIntent,
  type InviteIntent,
} from '@/lib/auth/invite-intent';

function clearIntent(response: NextResponse): NextResponse {
  response.cookies.set(INVITE_INTENT_COOKIE, '', { ...inviteIntentCookieOptions(), maxAge: 0 });
  return response;
}

/**
 * POST /api/invitations/accept-link  { token?, phone? }
 *
 * Adhesion par la SESSION a une invitation par lien (lot 4, conception A.5) :
 * parcours Google, ou employe deja connecte. Toujours apres un CLIC sur un
 * ecran qui montre le restaurant, les postes et le compte (constat H3).
 *
 * Ordre : origine + JSON, limiteur, session (getUser), double authentification
 * jamais court-circuitee, adresse confirmee, invitation (jeton du fragment ou
 * cookie signe), refus de la session de l'invitant, coupure du restaurant,
 * restaurant actif et limites du plan, adhesion (la base refait le controle de
 * l'invitant dans la transaction), journal, notification, effacement du cookie.
 */
export async function POST(request: Request) {
  let intent: InviteIntent | null = null;
  let freshAccount: { id: string; createdAt: string | undefined } | null = null;
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;
    const typeErr = requireJson(request);
    if (typeErr) return typeErr;

    const body: unknown = await request.json().catch(() => null);
    const parsed = acceptLinkSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Donnees invalides', details: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const token = parsed.data.token;
    intent = token ? null : readInviteIntent(request);
    if (!token && !intent) {
      return NextResponse.json({ error: 'Invitation introuvable' }, { status: 404 });
    }

    // Cle : le jeton, sinon l'invitation du cookie, toujours avec l'IP. Jamais
    // une chaine vide partagee par tous (contre-audit v2, N3).
    const ip = getClientIp(request);
    // Jamais le jeton brut comme cle Redis : son empreinte (audit PR #550 M3).
    const { success: allowed } = await invitationAcceptLimiter.check(
      `${token ? hashInvitationToken(token) : `invitation:${intent?.invitationId}`}:${ip}`,
    );
    if (!allowed) {
      return NextResponse.json(
        { error: 'Trop de requêtes. Réessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const sessionClient = await createClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }
    if (pendingPasswordStep(user)) {
      return NextResponse.json(
        { error: PASSWORD_RESET_REQUIRED_MESSAGE, code: PASSWORD_RESET_REQUIRED_CODE },
        { status: 403 },
      );
    }
    // Double authentification: un compte qui a un facteur n'accepte qu'en aal2.
    // La page envoie alors vers /auth/mfa, le cookie survit 15 minutes.
    if (!(await isMfaSatisfied(sessionClient, user))) {
      return NextResponse.json(
        { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
        { status: 403 },
      );
    }
    if (!user.email || !user.email_confirmed_at) {
      return NextResponse.json(
        {
          error: "Confirmez d'abord votre adresse e-mail, puis rouvrez le lien.",
          code: 'EMAIL_NOT_CONFIRMED',
        },
        { status: 403 },
      );
    }
    // Compte que le callback vient de creer (parcours Google, cookie pose
    // avant): supprime si l'adhesion echoue, sous les conditions du service.
    if (intent) freshAccount = { id: user.id, createdAt: user.created_at };

    const adminClient = createAdminClient();
    const tokenHash = token ? hashInvitationToken(token) : (intent?.tokenHash ?? '');
    const invitation = await createInvitationService(adminClient).validateTokenHash(
      tokenHash,
      token ? undefined : intent?.invitationId,
    );
    if (invitation.canal !== 'lien') {
      throw new ServiceError('Invitation introuvable ou déjà utilisée', 'NOT_FOUND');
    }

    // Le gerant ne consomme pas son propre lien avec son compte (la base le
    // refuse aussi: INVITER_SELF).
    const { data: inviterRow } = await adminClient
      .from('admin_users')
      .select('id')
      .eq('id', invitation.invited_by)
      .eq('tenant_id', invitation.tenant_id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (inviterRow) {
      freshAccount = null;
      return NextResponse.json(
        {
          error: "Vous avez créé ce lien : envoyez-le à votre employé, c'est lui qui l'ouvre.",
          code: 'INVITER_SELF',
        },
        { status: 403 },
      );
    }

    const locked = await tenantLockResponse(invitation.tenant_id);
    if (locked) return locked;
    // LIMITE ASSUMEE (audit PR #550, securite F6) : la limite du plan est lue ici,
    // hors de la transaction d'adhesion, comme pour le canal e-mail avant la PR.
    // Plusieurs employes qui cliquent a la meme seconde sur un dernier siege
    // libre peuvent donc le depasser : ecart de facturation, pas d'acces indu
    // (chaque entree reste une invitation valide d'un gerant habilite).
    await assertTenantAcceptsMember(adminClient, invitation.tenant_id, invitation.postes);

    const fullName =
      typeof user.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name
        : typeof user.user_metadata?.name === 'string'
          ? user.user_metadata.name
          : undefined;

    const { tenantSlug } = await createInvitationLinkService(adminClient).acceptLinkInvitation(
      invitation,
      {
        tokenHash,
        userId: user.id,
        email: user.email,
        fullName,
        phone: parsed.data.phone,
      },
    );
    freshAccount = null;

    // Journal d'audit: le membre qui accepte est l'auteur. Ni jeton ni numero.
    await createAuditService(adminClient, {
      tenantId: invitation.tenant_id,
      userId: user.id,
      userEmail: user.email,
      userRole: invitation.postes.join('+'),
    }).log({
      action: 'create',
      entityType: 'user',
      entityId: invitation.id,
      newData: { postes: invitation.postes, canal: 'lien' },
      metadata: {
        event: 'invitation_accepted',
        invitation_id: invitation.id,
        canal: 'lien',
        ip,
      },
    });

    return clearIntent(NextResponse.json({ success: true, tenantSlug }));
  } catch (error) {
    if (error instanceof ServiceError) {
      // Refus definitif apres un compte Google cree pour cette invitation: le
      // compte ne sert a rien, il est supprimé (conception A.8). Une panne
      // passagere (INTERNAL) le laisse: l'employe peut reessayer.
      if (freshAccount && intent && error.code !== 'INTERNAL') {
        await createInvitationLinkService(createAdminClient())
          .deleteFreshOrphanAccount(freshAccount.id, freshAccount.createdAt, intent.iat)
          .catch(() => false);
      }
      const reason = (error.details as { reason?: string } | undefined)?.reason;
      if (error.code === 'INTERNAL' && error.details) {
        logger.error('Invitation accept-link ServiceError details', {
          code: error.code,
          details: error.details,
        });
      }
      return NextResponse.json(
        { error: error.message, ...(reason ? { code: reason } : {}) },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('Invitation accept-link error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

/**
 * DELETE /api/invitations/accept-link : "Annuler" sur l'ecran de confirmation
 * du parcours Google (conception A.3 point 5). Efface le cookie, supprime le
 * compte qui vient d'etre cree s'il n'a toujours aucune ligne de membre et
 * qu'il est ne apres la pose du cookie, puis ferme la session.
 */
export async function DELETE(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const ip = getClientIp(request);
    const { success: allowed } = await invitationAcceptLimiter.check(`cancel:${ip}`);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Trop de requêtes. Réessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const intent = readInviteIntent(request);
    const sessionClient = await createClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    // Un compte a facteur verifie n'est jamais supprime hors aal2 (un compte
    // neuf n'en a pas: la condition ne gene que le cas anormal). Le niveau se
    // lit AVANT la fermeture de la session : apres `signOut` il ne vaudrait
    // plus rien (audit PR #550 F7).
    const mfaOk = user ? await isMfaSatisfied(sessionClient, user) : false;
    // Fermer la session d'abord (elle a besoin du compte), puis supprimer.
    if (user) await sessionClient.auth.signOut();
    if (user && intent && mfaOk) {
      await createInvitationLinkService(createAdminClient()).deleteFreshOrphanAccount(
        user.id,
        user.created_at,
        intent.iat,
      );
    }
    return clearIntent(NextResponse.json({ success: true }));
  } catch (error) {
    logger.error('Invitation accept-link cancel error', error);
    return clearIntent(NextResponse.json({ error: 'Erreur serveur' }, { status: 500 }));
  }
}
