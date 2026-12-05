import { createAdminClient } from '@/lib/supabase/admin';
import { after, NextResponse } from 'next/server';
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
import { createInvitationLinkService } from '@/services/invitation-link.service';
import { createAuditService } from '@/services/audit.service';
import { sendInvitationEmail } from '@/services/email.service';
import { linkToEmailSchema } from '@/lib/validations/invitation.schema';
import { hashInvitationToken } from '@/lib/invitation-token';
import { buildInviteUrl } from '@/lib/invite-whatsapp';
import { tenantLockResponse } from '@/lib/billing/tenant-lock-response';

/**
 * POST /api/invitations/link/email  { token, email, phone? }
 *
 * L'employe qui a recu un lien WhatsApp demande son acces par e-mail (lot 4,
 * conception A.4). Le lien devient une invitation par e-mail classique : le
 * nouveau jeton part dans la boite de l'adresse saisie, ce qui prouve qu'elle
 * est la sienne, puis il termine par le parcours e-mail deja audite.
 *
 * REPONSE IDENTIQUE dans tous les cas (adresse deja membre, retiree, deja
 * invitee, inconnue) : le porteur du lien n'apprend rien de l'adresse, et ne
 * peut en essayer qu'une par lien (l'ancien lien meurt a la conversion).
 */
export async function POST(request: Request) {
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;
    const typeErr = requireJson(request);
    if (typeErr) return typeErr;

    const body: unknown = await request.json().catch(() => null);
    const parsed = linkToEmailSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Donnees invalides',
          details: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    // Cle = empreinte du jeton (jamais le jeton brut chez Upstash) + borne par IP.
    const oldTokenHash = hashInvitationToken(parsed.data.token);
    const ipBudget = await invitationPublicIpLimiter.check(getClientIp(request));
    const { success: allowed } = await invitationValidateLimiter.check(oldTokenHash);
    if (!ipBudget.success || !allowed) {
      return NextResponse.json(
        { error: 'Trop de requetes. Reessayez plus tard.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const adminClient = createAdminClient();
    const invitation = await createInvitationService(adminClient).validateTokenHash(oldTokenHash);
    if (invitation.canal !== 'lien') {
      throw new ServiceError('Invitation introuvable ou deja utilisee', 'NOT_FOUND');
    }

    // Coupure du restaurant: un e-mail part en son nom (meme regle que le renvoi).
    const locked = await tenantLockResponse(invitation.tenant_id);
    if (locked) return locked;

    // Pas de plafond quotidien ici : le lien a DEJA paye son unite du plafond
    // des courriels a sa creation (link/route.ts) ou a son "Nouveau lien"
    // (resend/route.ts), et la conversion est a usage unique (ecriture
    // conditionnelle sur l'ancienne empreinte) : elle n'envoie qu'un courriel par
    // lien deja paye. Le compter ici le compterait deux fois (audit PR #550).
    const result = await createInvitationLinkService(adminClient).convertLinkToEmail({
      invitation,
      oldTokenHash,
      email: parsed.data.email,
      phone: parsed.data.phone,
    });

    if (result.outcome === 'converted') {
      const converted = result;
      // Le courriel part APRES la reponse : une conversion reussie ne dure pas
      // plus longtemps qu'un refus, donc le porteur du lien ne peut pas deviner
      // par le temps si l'adresse saisie est deja membre (audit PR #550 F3).
      after(async () => {
        try {
          const { data: tenant } = await adminClient
            .from('tenants')
            .select('name, logo_url')
            .eq('id', invitation.tenant_id)
            .single();
          const sent = await sendInvitationEmail(parsed.data.email, {
            restaurantName: tenant?.name || 'Restaurant',
            restaurantLogoUrl: tenant?.logo_url || undefined,
            postes: converted.invitation.postes,
            inviteUrl: buildInviteUrl(converted.token),
          });
          if (!sent) {
            logger.error('Lien converti: courriel non envoye', { invitationId: invitation.id });
          }
        } catch (emailError) {
          logger.error('Lien converti: envoi du courriel en echec', {
            invitationId: invitation.id,
            error: emailError,
          });
        }
        try {
          await createAuditService(adminClient, { tenantId: invitation.tenant_id }).log({
            action: 'update',
            entityType: 'user',
            entityId: invitation.id,
            newData: { canal: 'email', postes: converted.invitation.postes },
            metadata: { event: 'invitation_link_to_email', invitation_id: invitation.id },
          });
        } catch (auditError) {
          logger.error('Lien converti: journal non ecrit', {
            invitationId: invitation.id,
            error: auditError,
          });
        }
      });
    }

    // Meme phrase quelle que soit l'issue (constat M4).
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.code === 'VALIDATION') {
        return NextResponse.json({ error: error.message, expired: true }, { status: 410 });
      }
      if (error.code === 'NOT_FOUND') {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      logger.error('Lien vers e-mail: erreur de service', { code: error.code });
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
    logger.error('Lien vers e-mail: erreur', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
