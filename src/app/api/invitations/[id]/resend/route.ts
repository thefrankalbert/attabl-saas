import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import {
  invitationManageLimiter,
  invitationTenantDailyLimiter,
  getClientIp,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { createInvitationService } from '@/services/invitation.service';
import { createInvitationLinkService } from '@/services/invitation-link.service';
import { buildInviteUrl, buildInviteWhatsAppUrl } from '@/lib/invite-whatsapp';
import { sendInvitationEmail } from '@/services/email.service';
import { parseRouteUuid } from '@/lib/validations/common.schema';
import { checkInvitationSeat } from '@/lib/auth/invitation-creation-guard';
import { canManageInvitation } from '@/lib/auth/invitation-authority';
import { getTranslations } from 'next-intl/server';
import { retryAfterSeconds } from '@/lib/retry-after';
import { tenantLockResponse } from '@/lib/billing/tenant-lock-response';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    const ip = getClientIp(request);
    const { success: allowed } = await invitationManageLimiter.check(ip);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Trop de requêtes. Réessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Non autorise' }, { status: 401 });
    }

    if (!(await isMfaSatisfied(supabase, user))) {
      return NextResponse.json(
        { error: MFA_REQUIRED_MESSAGE, code: MFA_REQUIRED_CODE },
        { status: 403 },
      );
    }

    const { id: rawId } = await params;
    const parsedId = parseRouteUuid(rawId);
    if (!parsedId.ok) {
      return NextResponse.json({ error: parsedId.error }, { status: 400 });
    }
    const id = parsedId.id;

    // Fetch the invitation to get its tenant_id
    const adminClient = createAdminClient();
    const { data: existingInvitation } = await adminClient
      .from('invitations')
      .select('tenant_id, canal, prenom_prevu, postes, permission_overrides, status, expires_at')
      .eq('id', id)
      .single();

    if (!existingInvitation) {
      return NextResponse.json({ error: 'Invitation introuvable' }, { status: 404 });
    }

    // `team.manage`, et autorite sur ce que l'invitation donnerait: la regle
    // pour DONNER (inclus ou egal). Un gerant renvoie l'invitation d'un gerant,
    // jamais celle qui porte un droit qu'il n'a pas (voir `canManageInvitation`).
    if (!(await canManageInvitation(supabase, adminClient, user.id, existingInvitation))) {
      return NextResponse.json({ error: 'Accès refusé' }, { status: 403 });
    }

    // Coupure du restaurant: renvoyer une invitation envoie un courriel reel.
    const locked = await tenantLockResponse(existingInvitation.tenant_id);
    if (locked) return locked;

    // Une invitation expiree (encore `pending` en base) ne compte plus dans les
    // places promises: la renvoyer en reprend une, donc meme controle qu'a la
    // creation. Une invitation encore valide est deja comptee: pas de controle.
    if (
      existingInvitation.status === 'pending' &&
      existingInvitation.expires_at &&
      new Date(existingInvitation.expires_at) < new Date()
    ) {
      const seatRefusal = await checkInvitationSeat(
        adminClient,
        existingInvitation.tenant_id,
        existingInvitation.postes ?? [],
      );
      if (seatRefusal) return seatRefusal;
    }

    // P-10: un renvoi envoie un courriel reel comme une creation: meme plafond
    // quotidien par restaurant (sinon un renvoi en boucle contourne la limite).
    const daily = await invitationTenantDailyLimiter.check(existingInvitation.tenant_id);
    if (!daily.success) {
      const te = await getTranslations('errors');
      return NextResponse.json(
        // `code` : le bouton "Nouveau lien" affiche alors le message du plafond
        // quotidien et non "trop d'essais" (audit PR #550 M2). Sans effet pour le
        // renvoi par e-mail, qui ne lit pas ce champ.
        { error: te('invitationDailyLimit'), code: 'DAILY_LIMIT' },
        { status: 429, headers: { 'Retry-After': retryAfterSeconds(daily.reset) } },
      );
    }

    // Fetch tenant info for the email or the WhatsApp text
    const { data: tenant } = await adminClient
      .from('tenants')
      .select('name, logo_url, slug')
      .eq('id', existingInvitation.tenant_id)
      .single();

    // Lot 4: un lien WhatsApp ne part pas par courriel. "Nouveau lien" fabrique
    // un nouveau jeton (l'ancien meurt) et le rend UNE fois a l'ecran.
    if (existingInvitation.canal === 'lien') {
      const linkService = createInvitationLinkService(adminClient);
      const { invitation, token } = await linkService.regenerateLinkToken(
        id,
        existingInvitation.tenant_id,
      );
      const url = buildInviteUrl(token);
      return NextResponse.json({
        success: true,
        invitation,
        url,
        whatsappUrl: buildInviteWhatsAppUrl(
          url,
          tenant?.name || 'Restaurant',
          invitation.prenom_prevu,
        ),
      });
    }

    const service = createInvitationService(adminClient);
    const { invitation, token } = await service.resendInvitation(id);

    // Lot 4: jeton rendu une fois par le service, dans le fragment `#t=`.
    const inviteUrl = buildInviteUrl(token);

    // Le resultat de l'envoi etait ignore: "Invitation renvoyee" s'affichait
    // meme quand le courriel n'etait pas parti (audit 2026-11-10, C-031). On
    // le rapporte comme la creation d'invitation (`emailSent`).
    let emailSent = false;
    try {
      // Canal e-mail: l'adresse est toujours la (contrainte invitations_canal_email).
      emailSent = invitation.email
        ? await sendInvitationEmail(invitation.email, {
            restaurantName: tenant?.name || 'Restaurant',
            restaurantLogoUrl: tenant?.logo_url || undefined,
            postes: invitation.postes,
            inviteUrl,
          })
        : false;
    } catch (emailError) {
      logger.error('Invitation resend email threw', { invitationId: id, error: emailError });
    }
    if (!emailSent) {
      logger.error('Invitation resend email failed', { invitationId: id });
    }

    // Le jeton n'est jamais dans la reponse (seul le courriel le porte).
    return NextResponse.json({ success: true, invitation, emailSent });
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.details) {
        logger.error('Invitation resend ServiceError details', {
          code: error.code,
          details: error.details,
        });
      }
      return NextResponse.json(
        { error: error.message },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    logger.error('Invitation resend error', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
