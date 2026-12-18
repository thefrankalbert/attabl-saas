import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { acceptEmailInvitation, type AcceptInvitationInput } from './invitation-accept.service';
import { memberRemovedError, membershipState } from './invitation-membership';
import { getExpiresAt, INVITATION_COLUMNS } from './invitation-shared';
import { logger } from '@/lib/logger';
import { generateInvitationToken, hashInvitationToken } from '@/lib/invitation-token';
import type { Invitation, IssuedInvitation } from '@/types/invitation.types';
import type { PermissionMap, StaffPoste } from '@/types/permission.types';

interface CreateInvitationInput {
  tenantId: string;
  email: string;
  postes: StaffPoste[];
  invitedBy: string;
  permissionOverrides?: PermissionMap;
}

const DUPLICATE_PENDING_MESSAGE =
  "Une invitation est déjà en attente pour cet e-mail. Renvoyez-la ou annulez-la avant d'en créer une nouvelle.";

export { MAX_TEAM_ROWS, MEMBER_REMOVED } from './invitation-membership';

export interface InvitationService {
  assertNotAlreadyMember(tenantId: string, email: string): Promise<void>;
  assertNoPendingDuplicate(tenantId: string, email: string): Promise<void>;
  createInvitation(input: CreateInvitationInput): Promise<IssuedInvitation>;
  validateToken(token: string): Promise<Invitation>;
  validateTokenHash(tokenHash: string, invitationId?: string): Promise<Invitation>;
  acceptInvitation(input: AcceptInvitationInput): Promise<{ tenantSlug: string }>;
  cancelInvitation(invitationId: string): Promise<void>;
  resendInvitation(invitationId: string): Promise<IssuedInvitation>;
  getPendingInvitations(
    tenantId: string,
    options?: { page?: number; pageSize?: number },
  ): Promise<{ invitations: Invitation[]; total: number }>;
}

export function createInvitationService(supabase: SupabaseClient): InvitationService {
  return {
    /** Refuse si une invitation valide attend deja cette adresse (doublon avant la limite du plan). */
    async assertNoPendingDuplicate(tenantId: string, email: string): Promise<void> {
      const { data, error } = await supabase
        .from('invitations')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('email', email)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .limit(1)
        .maybeSingle();
      if (error) {
        throw new ServiceError('Lecture des invitations impossible', 'INTERNAL', error);
      }
      if (data) throw new ServiceError(DUPLICATE_PENDING_MESSAGE, 'VALIDATION');
    },

    /**
     * Refuse d'inviter une adresse qui est DEJA membre de ce restaurant (audit
     * 2026-11-10, C-072): l'invitation etait acceptee, souvent avec un autre
     * role que celui du membre, et creait un doublon dans l'equipe.
     *
     * Ne revele rien qu'on ne sache déjà: l'invitant voit la liste de SON equipe.
     * La regle anti-enumeration de createInvitation (meme reponse qu'un compte
     * existe ou non AILLEURS) est intacte, cette lecture ne porte que sur ce
     * restaurant.
     *
     * B54 (decision du proprietaire du 2026-11-24): un membre RETIRE
     * (deleted_at) n'est pas reinvitable. Refus des la creation, pour que
     * l'invitant le sache tout de suite. La lecture ne porte que sur CE
     * restaurant: elle ne dit rien d'une adresse connue ailleurs.
     */
    async assertNotAlreadyMember(tenantId: string, email: string): Promise<void> {
      const state = await membershipState(supabase, tenantId, email);
      if (state === 'active') {
        throw new ServiceError(
          'Cette personne fait déjà partie de votre équipe. Modifiez ses postes depuis la liste des membres.',
          'VALIDATION',
        );
      }
      if (state === 'removed') {
        throw memberRemovedError(
          "Cette adresse a été retirée de votre équipe et ne peut pas être réinvitée. Contactez le support ATTABL si c'est une erreur.",
        );
      }
    },

    async createInvitation(input: CreateInvitationInput): Promise<IssuedInvitation> {
      // SECURITE (constat SVC-12, prise de controle de compte). Il y avait ici
      // une branche "le compte existe deja -> on l'ajoute DIRECTEMENT dans
      // admin_users", sans jeton ni consentement du titulaire. Elle donnait a
      // tout owner/admin, en ne connaissant que l'email d'une personne (souvent
      // public: c'est le contact du restaurant), une ligne admin_users pointant
      // vers le compte auth de cette personne - super_admin inclus. Il s'en
      // servait ensuite via actionResetUserPassword / actionUpdateUserEmail,
      // qui agissent sur le compte auth GLOBAL, pour en prendre le controle.
      //
      // Desormais il n'existe plus qu'UN seul chemin: une invitation avec
      // jeton, envoyee a l'adresse du titulaire, que lui seul peut accepter
      // (POST /api/invitations/accept -> acceptInvitation, qui relie le compte
      // existant au tenant). Effet de bord voulu: la reponse est identique que
      // l'email existe ou non, donc elle ne permet plus d'enumerer les comptes.

      // Reject a duplicate pending invitation for the same (tenant, email): the
      // token UNIQUE constraint does not prevent multiple pending rows for one
      // email, which clutters the pending list and confuses the invitee about
      // which link is valid. To re-send, use the resend action (fresh token).
      //
      // B53: cette lecture ne fait que donner le message tot. Le verrou est
      // l'index unique partiel (tenant_id, lower(email)) WHERE status='pending'
      // (migration 20261124180000): deux envois simultanes passaient tous deux
      // la lecture, et `maybeSingle` sur deux lignes rendait une erreur non lue
      // qui laissait passer tous les doublons suivants.
      //
      // Une invitation `pending` dont la date est passee n'est marquee `expired`
      // qu'a sa lecture (validateToken, liste). Sans ce menage, elle bloquait
      // pour toujours une nouvelle invitation a la meme adresse (l'index unique
      // ne voit que le statut). Elle passe donc d'abord a `expired`.
      const { count: expiredCount, error: expireError } = await supabase
        .from('invitations')
        .update({ status: 'expired' }, { count: 'exact' })
        .eq('tenant_id', input.tenantId)
        .eq('email', input.email)
        .eq('status', 'pending')
        .lt('expires_at', new Date().toISOString());
      if (expireError) {
        logger.error('createInvitation: expiration des invitations périmées impossible', {
          tenantId: input.tenantId,
          error: expireError,
        });
        throw new ServiceError('Lecture des invitations impossible', 'INTERNAL', expireError);
      }
      if (expiredCount) {
        logger.info('createInvitation: invitation perimee marquee expiree', {
          tenantId: input.tenantId,
          expiredCount,
        });
      }

      const { data: existingPending, error: pendingError } = await supabase
        .from('invitations')
        .select('id')
        .eq('tenant_id', input.tenantId)
        .eq('email', input.email)
        .eq('status', 'pending')
        .limit(1)
        .maybeSingle();
      if (pendingError) {
        logger.error('createInvitation: lecture des invitations en attente impossible', {
          tenantId: input.tenantId,
          error: pendingError,
        });
        throw new ServiceError('Lecture des invitations impossible', 'INTERNAL', pendingError);
      }

      if (existingPending) {
        throw new ServiceError(DUPLICATE_PENDING_MESSAGE, 'VALIDATION');
      }

      // Lot 4 (constat M9): la base ne recoit que l'EMPREINTE du jeton. Le
      // jeton brut est rendu a la route, qui construit le lien de l'e-mail.
      const token = generateInvitationToken();
      const expiresAt = getExpiresAt();

      const { data: invitation, error } = await supabase
        .from('invitations')
        .insert({
          tenant_id: input.tenantId,
          canal: 'email',
          email: input.email,
          // La colonne `role` n'existe plus (retiree par MIG5, 20261206020000).
          postes: input.postes,
          permission_overrides: input.permissionOverrides ?? null,
          invited_by: input.invitedBy,
          token_hash: hashInvitationToken(token),
          expires_at: expiresAt,
          status: 'pending',
        })
        .select(INVITATION_COLUMNS)
        .single();

      // B53: l'index unique a tranche la course, meme message que la lecture.
      if (error?.code === '23505') {
        throw new ServiceError(DUPLICATE_PENDING_MESSAGE, 'VALIDATION', error);
      }
      if (error || !invitation) {
        // B66: le message Postgres reste au journal, jamais dans la reponse.
        logger.error('createInvitation: insertion impossible', {
          tenantId: input.tenantId,
          error,
        });
        throw new ServiceError("Erreur lors de la création de l'invitation", 'INTERNAL', error);
      }

      return { invitation: invitation as Invitation, token };
    },

    async validateToken(token: string): Promise<Invitation> {
      // Lot 4: recherche par l'empreinte du jeton lu dans le fragment `#t=`.
      // La page ne lit plus `?token=` (lot 4 C) : un ancien lien e-mail est
      // annonce comme expire, sans que sa valeur soit lue.
      return this.validateTokenHash(hashInvitationToken(token));
    },

    async validateTokenHash(tokenHash: string, invitationId?: string): Promise<Invitation> {
      let query = supabase
        .from('invitations')
        .select(`${INVITATION_COLUMNS}, tenants(name, logo_url, slug)`)
        .eq('token_hash', tokenHash)
        .eq('status', 'pending');
      // Parcours Google: le cookie signe porte l'identifiant ET l'empreinte.
      if (invitationId) query = query.eq('id', invitationId);
      const { data: invitation, error } = await query.single();

      if (error || !invitation) {
        throw new ServiceError('Invitation introuvable ou déjà utilisée', 'NOT_FOUND');
      }

      if (new Date(invitation.expires_at) < new Date()) {
        // Best-effort cleanup: the throw below already rejects the token for this
        // request; a failed update only leaves the row 'pending' until next listing.
        const { error: expireError } = await supabase
          .from('invitations')
          .update({ status: 'expired' })
          .eq('id', invitation.id);
        if (expireError) {
          logger.warn('validateToken: failed to mark invitation expired', {
            invitationId: invitation.id,
            error: expireError,
          });
        }
        throw new ServiceError('Cette invitation a expiré', 'VALIDATION');
      }

      return invitation as unknown as Invitation;
    },

    async acceptInvitation(input: AcceptInvitationInput): Promise<{ tenantSlug: string }> {
      // Corps extrait dans invitation-accept.service.ts (audit PR #550 M6).
      return acceptEmailInvitation(supabase, input, this);
    },

    async cancelInvitation(invitationId: string): Promise<void> {
      const { error, count } = await supabase
        .from('invitations')
        .update({ status: 'cancelled' }, { count: 'exact' })
        .eq('id', invitationId)
        .eq('status', 'pending');

      if (error) {
        throw new ServiceError("Erreur lors de l'annulation", 'INTERNAL', error);
      }
      // Zero ligne = l'invitation n'est plus en attente (acceptee entre-temps,
      // deja annulee). Repondre un succes faisait croire a l'admin qu'il avait
      // coupe un acces qui existe (revue L022, A23).
      if (count === 0) {
        throw new ServiceError(
          "Cette invitation n'est plus en attente (déjà acceptée ou annulée).",
          'CONFLICT',
        );
      }
    },

    async resendInvitation(invitationId: string): Promise<IssuedInvitation> {
      // Canal e-mail seulement (un lien WhatsApp se regenere par le service des
      // liens). Nouveau jeton: seule son empreinte va en base, l'ancien meurt.
      const token = generateInvitationToken();
      const expiresAt = getExpiresAt();

      const { data: invitation, error } = await supabase
        .from('invitations')
        .update({
          token_hash: hashInvitationToken(token),
          expires_at: expiresAt,
          status: 'pending',
        })
        .eq('id', invitationId)
        .eq('canal', 'email')
        .eq('status', 'pending')
        .select(INVITATION_COLUMNS)
        .maybeSingle();

      // Le texte brut de PostgREST reste dans `details`, jamais dans le message
      // renvoye au client (revue L021, A22).
      if (error) {
        throw new ServiceError("Erreur lors du renvoi de l'invitation", 'INTERNAL', error);
      }
      if (!invitation) {
        throw new ServiceError(
          "Cette invitation n'est plus en attente (déjà acceptée ou annulée).",
          'CONFLICT',
        );
      }

      return { invitation: invitation as Invitation, token };
    },

    async getPendingInvitations(
      tenantId: string,
      options?: { page?: number; pageSize?: number },
    ): Promise<{ invitations: Invitation[]; total: number }> {
      const page = options?.page ?? 1;
      const pageSize = options?.pageSize ?? 25;
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      const { data, error, count } = await supabase
        .from('invitations')
        .select(INVITATION_COLUMNS, { count: 'exact' })
        .eq('tenant_id', tenantId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        // B66: la route GET renvoie error.message; le detail reste dans `details`
        // (journalise par la route), jamais dans le texte.
        throw new ServiceError('Erreur lors du chargement des invitations', 'INTERNAL', error);
      }

      const now = new Date();
      const valid: Invitation[] = [];
      const expiredIds: string[] = [];

      for (const inv of (data || []) as Invitation[]) {
        if (new Date(inv.expires_at) < now) {
          expiredIds.push(inv.id);
        } else {
          valid.push(inv);
        }
      }

      if (expiredIds.length > 0) {
        const { error: expireError } = await supabase
          .from('invitations')
          .update({ status: 'expired' })
          .in('id', expiredIds);
        if (expireError) {
          logger.warn('getPendingInvitations: failed to mark invitations expired', {
            tenantId,
            expiredCount: expiredIds.length,
            error: expireError,
          });
        }
      }

      return { invitations: valid, total: count ?? valid.length };
    },
  };
}
