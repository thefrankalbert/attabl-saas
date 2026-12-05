import { isMfaSatisfied, MFA_REQUIRED_CODE, MFA_REQUIRED_MESSAGE } from '@/lib/auth/mfa-assurance';
import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import {
  invitationManageLimiter,
  invitationTenantDailyLimiter,
  getClientIp,
} from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/csrf';
import { createInvitationLinkService } from '@/services/invitation-link.service';
import { createAuditService } from '@/services/audit.service';
import { createLinkInvitationSchema } from '@/lib/validations/invitation.schema';
import { guardInvitationCreation } from '@/lib/auth/invitation-creation-guard';
import { buildInviteUrl, buildInviteWhatsAppUrl } from '@/lib/invite-whatsapp';
import { runApiRoute } from '@/lib/api-route-context';
import { getTranslations } from 'next-intl/server';
import { retryAfterSeconds } from '@/lib/retry-after';

/**
 * POST /api/invitations/link  { postes, first_name?, permission_overrides? }
 *
 * Cree une invitation par LIEN (lot 4, conception A.1). Memes controles que
 * l'invitation par e-mail (`guardInvitationCreation`), meme plafond quotidien
 * par restaurant. Rend le lien UNE seule fois : la base n'en garde que
 * l'empreinte.
 */
export async function POST(request: Request) {
  return runApiRoute(request, async () => {
    try {
      const originErr = verifyOrigin(request);
      if (originErr) return originErr;

      const ip = getClientIp(request);
      const { success: allowed } = await invitationManageLimiter.check(ip);
      if (!allowed) {
        return NextResponse.json(
          { error: 'Trop de requetes. Reessayez plus tard.' },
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

      const body: unknown = await request.json().catch(() => null);
      const parsed = createLinkInvitationSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message ?? 'Donnees invalides',
            details: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }

      const guard = await guardInvitationCreation(
        supabase,
        user.id,
        parsed.data.postes,
        parsed.data.permission_overrides,
      );
      if (!guard.ok) return guard.response;
      const { tenantId, actor, adminClient } = guard;

      // Meme plafond quotidien que les courriels d'invitation (partage).
      const daily = await invitationTenantDailyLimiter.check(tenantId);
      if (!daily.success) {
        const te = await getTranslations('errors');
        return NextResponse.json(
          { error: te('invitationDailyLimit'), code: 'DAILY_LIMIT' },
          { status: 429, headers: { 'Retry-After': retryAfterSeconds(daily.reset) } },
        );
      }

      const service = createInvitationLinkService(adminClient);
      const { invitation, token } = await service.createLinkInvitation({
        tenantId,
        postes: parsed.data.postes,
        invitedBy: actor.adminUserId,
        firstName: parsed.data.first_name,
        permissionOverrides: parsed.data.permission_overrides,
      });

      // Journal d'audit, sans le jeton ni le lien.
      await createAuditService(adminClient, {
        tenantId,
        userId: user.id,
        userEmail: user.email ?? undefined,
        userRole: actor.postes.join('+'),
      }).log({
        action: 'create',
        entityType: 'user',
        entityId: invitation.id,
        newData: { canal: 'lien', postes: invitation.postes, status: invitation.status },
        metadata: { event: 'invitation_created', invitation_id: invitation.id, canal: 'lien' },
      });

      const { data: tenant } = await adminClient
        .from('tenants')
        .select('name')
        .eq('id', tenantId)
        .single();

      const url = buildInviteUrl(token);
      return NextResponse.json(
        {
          success: true,
          invitation,
          url,
          whatsappUrl: buildInviteWhatsAppUrl(
            url,
            tenant?.name || 'Restaurant',
            invitation.prenom_prevu,
          ),
        },
        { status: 201 },
      );
    } catch (error) {
      if (error instanceof ServiceError) {
        const reason = (error.details as { reason?: string } | undefined)?.reason;
        if (error.details && !reason) {
          logger.error('Invitation link POST ServiceError details', {
            code: error.code,
            details: error.details,
          });
        }
        return NextResponse.json(
          { error: error.message, ...(reason ? { code: reason } : {}) },
          { status: serviceErrorToStatus(error.code) },
        );
      }
      logger.error('Invitation link POST error', error);
      return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
  });
}
