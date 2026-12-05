import type { SupabaseClient } from '@supabase/supabase-js';

import { ServiceError } from './errors';
import { createInvitationService, MEMBER_REMOVED } from './invitation.service';
import {
  getExpiresAt,
  INVITATION_COLUMNS,
  INVITER_CHECK_UNAVAILABLE_MESSAGE,
  INVITER_NOT_ALLOWED_MESSAGE,
  membershipError,
} from './invitation-shared';
import { inviterStillAllows } from './invitation-rights';
import { notifyMemberJoined } from './invitation-notify';
import { logger } from '@/lib/logger';
import { isSeatLimitError, SEAT_LIMIT_INVITEE_MESSAGE } from './plan-enforcement.service';
import { generateInvitationToken, hashInvitationToken } from '@/lib/invitation-token';
import type { Invitation, IssuedInvitation } from '@/types/invitation.types';
import type { PermissionMap, StaffPoste } from '@/types/permission.types';

/**
 * Invitation par LIEN, envoye par WhatsApp (lot 4 des roles, conception A.1 a
 * A.8). Le lien ne porte aucune adresse : l'employe entre avec Google, ou
 * change le lien en invitation par e-mail (le jeton final part alors dans SA
 * boite, preuve que l'adresse est la sienne).
 *
 * La base ne garde que l'empreinte du jeton : le lien se montre UNE fois au
 * gerant, puis "Nouveau lien" en fabrique un autre (l'ancien meurt).
 */

/**
 * Plafond de liens en attente par restaurant (conception A.6). LIMITE ASSUMEE
 * (audit PR #550, regressions F5) : on compte puis on insere, sans verrou, donc
 * deux creations simultanees peuvent depasser 20 d'un ou deux liens. Ce n'est
 * pas une barriere de securite (le vrai garde-fou est le limiteur de creation
 * et la limite du plan a l'adhesion) : un lien de plus n'ouvre aucun acces.
 */
export const MAX_PENDING_LINKS = 20;

const LINK_LIMIT_MESSAGE =
  "Vous avez deja 20 liens en attente. Annulez ceux qui ne servent plus avant d'en creer un autre.";

const NOT_PENDING_MESSAGE = "Cette invitation n'est plus en attente (deja acceptee ou annulee).";

interface CreateLinkInput {
  tenantId: string;
  postes: StaffPoste[];
  /** `admin_users.id` de l'invitant. */
  invitedBy: string;
  firstName?: string;
  permissionOverrides?: PermissionMap;
}

interface ConvertInput {
  /** Invitation deja validee par l'empreinte du jeton du lien. */
  invitation: Invitation;
  oldTokenHash: string;
  email: string;
  phone?: string;
}

/** Issue de la conversion : la route repond PAREIL dans les deux cas (A.4). */
export type ConvertOutcome =
  { outcome: 'converted'; invitation: Invitation; token: string } | { outcome: 'refused' };

interface AcceptLinkInput {
  tokenHash: string;
  /** Compte de la SESSION (`auth.getUser()`), jamais fourni par le client. */
  userId: string;
  /** Adresse confirmee de ce compte. */
  email: string;
  fullName?: string;
  phone?: string;
}

/** Message et statut HTTP de chaque refus de `accept_link_invitation`. */
const ACCEPT_REFUSALS: Record<string, { message: string; code: ServiceError['code'] }> = {
  INVITATION_NOT_FOUND: { message: 'Invitation introuvable ou deja utilisee', code: 'NOT_FOUND' },
  INVITATION_EXPIRED: { message: 'Cette invitation a expire', code: 'VALIDATION' },
  INVITER_NOT_ALLOWED: { message: INVITER_NOT_ALLOWED_MESSAGE, code: 'CONFLICT' },
  INVITER_SELF: {
    message: "Vous avez cree ce lien : envoyez-le a votre employe, c'est lui qui l'ouvre.",
    code: 'AUTH',
  },
  MEMBER_REMOVED: {
    message: 'Votre compte a ete retire de ce restaurant. Contactez le support ATTABL.',
    code: 'CONFLICT',
  },
  ALREADY_MEMBER: { message: 'Vous faites deja partie de cette equipe.', code: 'CONFLICT' },
};

export function createInvitationLinkService(supabase: SupabaseClient) {
  async function cancel(invitation: Pick<Invitation, 'id' | 'tenant_id'>): Promise<void> {
    const { error } = await supabase
      .from('invitations')
      .update({ status: 'cancelled' })
      .eq('id', invitation.id)
      .eq('tenant_id', invitation.tenant_id)
      .eq('status', 'pending');
    if (error) {
      logger.error('Lien d invitation: annulation impossible', {
        invitationId: invitation.id,
        error: error.message,
      });
    }
  }

  return {
    async createLinkInvitation(input: CreateLinkInput): Promise<IssuedInvitation> {
      // Un lien en attente perime ne compte plus dans le plafond.
      const { error: expireError } = await supabase
        .from('invitations')
        .update({ status: 'expired' })
        .eq('tenant_id', input.tenantId)
        .eq('canal', 'lien')
        .eq('status', 'pending')
        .lt('expires_at', new Date().toISOString());
      if (expireError) {
        throw new ServiceError('Lecture des invitations impossible', 'INTERNAL', expireError);
      }

      const { count, error: countError } = await supabase
        .from('invitations')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', input.tenantId)
        .eq('canal', 'lien')
        .eq('status', 'pending');
      if (countError || typeof count !== 'number') {
        throw new ServiceError('Lecture des invitations impossible', 'INTERNAL', countError);
      }
      if (count >= MAX_PENDING_LINKS) {
        throw new ServiceError(LINK_LIMIT_MESSAGE, 'VALIDATION', { reason: 'LINK_LIMIT' });
      }

      const token = generateInvitationToken();
      const { data, error } = await supabase
        .from('invitations')
        .insert({
          tenant_id: input.tenantId,
          canal: 'lien',
          email: null,
          prenom_prevu: input.firstName ?? null,
          postes: input.postes,
          permission_overrides: input.permissionOverrides ?? null,
          invited_by: input.invitedBy,
          token_hash: hashInvitationToken(token),
          expires_at: getExpiresAt(),
          status: 'pending',
        })
        .select(INVITATION_COLUMNS)
        .single();
      if (error || !data) {
        logger.error('Lien d invitation: insertion impossible', {
          tenantId: input.tenantId,
          error: error?.message,
        });
        throw new ServiceError("Erreur lors de la creation de l'invitation", 'INTERNAL', error);
      }
      return { invitation: data as Invitation, token };
    },

    /** "Nouveau lien" : nouveau jeton, 24 h de plus, l'ancien lien meurt. */
    async regenerateLinkToken(invitationId: string, tenantId: string): Promise<IssuedInvitation> {
      const token = generateInvitationToken();
      const { data, error } = await supabase
        .from('invitations')
        .update({
          token_hash: hashInvitationToken(token),
          // Le jeton en clair d'un ancien envoi ne survit pas au renouvellement :
          // une instance encore sur l'ancien code n'accepterait sinon plus
          // l'ancien lien avec une echeance prolongee (audit PR #550 F2).
          token: null,
          expires_at: getExpiresAt(),
        })
        .eq('id', invitationId)
        .eq('tenant_id', tenantId)
        .eq('canal', 'lien')
        .eq('status', 'pending')
        .select(INVITATION_COLUMNS)
        .maybeSingle();
      if (error) {
        throw new ServiceError("Erreur lors du renvoi de l'invitation", 'INTERNAL', error);
      }
      if (!data) throw new ServiceError(NOT_PENDING_MESSAGE, 'CONFLICT');
      return { invitation: data as Invitation, token };
    },

    /**
     * Le porteur du lien demande son acces par e-mail (conception A.4).
     *
     * Une seule ecriture conditionnelle sur l'ANCIENNE empreinte : le lien ne se
     * convertit qu'une fois, et l'ancien lien WhatsApp meurt. Dans tous les cas
     * de refus (adresse deja membre, retiree, deja invitee, course perdue),
     * l'invitation est annulee et AUCUN e-mail ne part ; la route repond la
     * meme phrase que pour une conversion reussie, donc le porteur du lien
     * n'apprend rien de l'adresse saisie (constat M4).
     */
    async convertLinkToEmail(input: ConvertInput): Promise<ConvertOutcome> {
      const { invitation } = input;
      if (invitation.canal !== 'lien') return { outcome: 'refused' };

      try {
        await createInvitationService(supabase).assertNotAlreadyMember(
          invitation.tenant_id,
          input.email,
        );
      } catch (err) {
        if (err instanceof ServiceError && err.code !== 'INTERNAL') {
          const reason = (err.details as { reason?: string } | undefined)?.reason;
          logger.info('Lien d invitation: conversion refusee', {
            invitationId: invitation.id,
            cause: reason === MEMBER_REMOVED ? 'membre_retire' : 'deja_membre',
          });
          await cancel(invitation);
          return { outcome: 'refused' };
        }
        throw err;
      }

      const token = generateInvitationToken();
      const { data, error } = await supabase
        .from('invitations')
        .update({
          canal: 'email',
          email: input.email,
          telephone_contact: input.phone ?? null,
          token_hash: hashInvitationToken(token),
          token: null,
          expires_at: getExpiresAt(),
        })
        .eq('id', invitation.id)
        .eq('tenant_id', invitation.tenant_id)
        .eq('token_hash', input.oldTokenHash)
        .eq('canal', 'lien')
        .eq('status', 'pending')
        .select(INVITATION_COLUMNS)
        .maybeSingle();

      // 23505 : une invitation e-mail attend deja cette adresse (index unique).
      if (error?.code === '23505') {
        logger.info('Lien d invitation: conversion refusee', {
          invitationId: invitation.id,
          cause: 'doublon',
        });
        await cancel(invitation);
        return { outcome: 'refused' };
      }
      if (error) {
        throw new ServiceError('Conversion du lien impossible', 'INTERNAL', error);
      }
      // Zero ligne : le lien a deja servi (course entre deux envois).
      if (!data) return { outcome: 'refused' };
      return { outcome: 'converted', invitation: data as Invitation, token };
    },

    /**
     * Adhesion par la SESSION (parcours Google et "deja connecte"). La base
     * refait le controle de l'invitant dans la transaction ; la copie
     * applicative ci-dessous refuse plus tot et avec le bon message.
     */
    async acceptLinkInvitation(
      invitation: Invitation,
      input: AcceptLinkInput,
    ): Promise<{ tenantSlug: string; tenantId: string; memberName: string }> {
      const verdict = await inviterStillAllows(supabase, invitation);
      if (verdict === 'unknown') {
        // Panne de lecture : refus reessayable, l'invitation et le compte
        // neuf (parcours Google) restent intacts (audit PR #550 M2).
        throw new ServiceError(INVITER_CHECK_UNAVAILABLE_MESSAGE, 'INTERNAL', {
          reason: 'INVITER_CHECK_UNAVAILABLE',
        });
      }
      if (verdict === 'denied') {
        await cancel(invitation);
        const refusal = ACCEPT_REFUSALS.INVITER_NOT_ALLOWED;
        throw new ServiceError(refusal.message, refusal.code, { reason: 'INVITER_NOT_ALLOWED' });
      }

      const { data, error } = await supabase.rpc('accept_link_invitation', {
        p_token_hash: input.tokenHash,
        p_user_id: input.userId,
        p_email: input.email,
        p_full_name: input.fullName ?? null,
        p_phone: input.phone ?? null,
      });
      // B75: la derniere place a ete prise entre la verification et l'adhesion.
      if (isSeatLimitError(error)) {
        throw new ServiceError(SEAT_LIMIT_INVITEE_MESSAGE, 'CONFLICT', error);
      }
      if (error) {
        // Ni le texte ni le code Postgres ne partent au client (regle S2').
        logger.error('Lien d invitation: adhesion refusee par la base', {
          invitationId: invitation.id,
          code: error.code,
          error: error.message,
        });
        throw new ServiceError(
          'Impossible de vous ajouter a ce restaurant pour le moment. Reessayez plus tard.',
          'INTERNAL',
        );
      }
      const code = membershipError(data);
      if (code) {
        const refusal = ACCEPT_REFUSALS[code];
        if (!refusal) {
          logger.error('Lien d invitation: refus inattendu', { invitationId: invitation.id, code });
          throw new ServiceError(
            'Impossible de vous ajouter a ce restaurant pour le moment. Reessayez plus tard.',
            'INTERNAL',
          );
        }
        throw new ServiceError(refusal.message, refusal.code, { reason: code });
      }

      const row = data as { tenantSlug?: string; tenantId?: string } | null;
      const memberName = input.fullName?.trim() || invitation.prenom_prevu || input.email;
      await notifyMemberJoined(supabase, {
        tenantId: invitation.tenant_id,
        memberName,
        memberEmail: input.email,
        postes: invitation.postes,
        invitedBy: invitation.invited_by,
      });
      return {
        tenantSlug: row?.tenantSlug ?? '',
        tenantId: row?.tenantId ?? invitation.tenant_id,
        memberName,
      };
    },

    /**
     * Compte Google cree pour rien (Annuler, ou adhesion impossible) : supprime
     * SEULEMENT s'il n'a aucune ligne de membre et qu'il est ne apres la pose du
     * cookie d'invitation (`createdAfter`, contre-audit v2 N2). Un compte qui
     * existait avant n'est jamais touche.
     */
    async deleteFreshOrphanAccount(
      userId: string,
      accountCreatedAt: string | undefined,
      createdAfter: number,
    ): Promise<boolean> {
      const created = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN;
      if (!Number.isFinite(created) || created < createdAfter) return false;

      const { count, error } = await supabase
        .from('admin_users')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId);
      if (error || typeof count !== 'number' || count > 0) return false;

      const { error: deleteError } = await supabase.auth.admin.deleteUser(userId);
      if (deleteError) {
        logger.error('Lien d invitation: compte orphelin non supprime', {
          error: deleteError.message,
        });
        return false;
      }
      logger.info('Lien d invitation: compte Google orphelin supprime');
      return true;
    },
  };
}
