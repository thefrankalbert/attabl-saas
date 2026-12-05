import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { inviterStillAllows } from './invitation-rights';
import { notifyMemberJoined } from './invitation-notify';
import {
  getExpiresAt,
  INVITATION_COLUMNS,
  INVITER_NOT_ALLOWED_MESSAGE,
  membershipError,
} from './invitation-shared';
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

interface AcceptInvitationInput {
  token: string;
  fullName?: string;
  password?: string;
  /** Numero de contact facultatif (deja normalise par le schema). */
  phone?: string;
  /**
   * Email de la session authentifiee qui accepte, verifie cote serveur par
   * `auth.getUser()` dans la route. Jamais fourni par le client. Exige quand
   * l'adresse invitee possede deja un compte (voir acceptInvitation).
   */
  authenticatedEmail?: string;
  /**
   * Identifiant du compte auth de cette meme session (`auth.getUser().id`),
   * lui aussi verifie cote serveur et jamais fourni par le client.
   *
   * SECURITE (refutation R1' du contre-audit LOT 4): c'est CE compte qui est
   * enrole, et plus le `user_id` lu dans `admin_users` - colonne miroir qu'un
   * owner peut faire pointer vers une adresse arbitraire
   * (`actionUpdateUserEmail` ecrit le miroir avant que le compte auth soit
   * renomme). Verifier le consentement sur l'invitation et rattacher un compte
   * designe par le miroir, c'etait raisonner sur deux objets differents.
   */
  authenticatedUserId?: string;
}

const DUPLICATE_PENDING_MESSAGE =
  'Une invitation est deja en attente pour cet email. Renvoyez-la ou annulez-la avant d en creer une nouvelle.';

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Plafond de lecture de l'equipe d'un restaurant (bien au-dessus des forfaits),
 * egal au plafond `max_rows` que le depot suppose a PostgREST (1000, voir
 * menu-search.service.ts). La verification ne s'y fie pas: elle compare le
 * nombre exact de lignes au nombre recu (contre-audit 4).
 */
export const MAX_TEAM_ROWS = 1000;

/**
 * Code metier (B54, decision du proprietaire du 2026-11-24): l'adresse a ete
 * RETIREE de ce restaurant (ligne `admin_users` gardee avec `deleted_at`). Une
 * invitation ne la reactive jamais: elle est refusee, a la creation comme a
 * l'acceptation. Renvoye au client dans le champ `code` des routes.
 */
export const MEMBER_REMOVED = 'MEMBER_REMOVED';

function memberRemovedError(message: string, cause?: unknown): ServiceError {
  return new ServiceError(message, 'CONFLICT', { reason: MEMBER_REMOVED, cause });
}

export interface InvitationService {
  assertNotAlreadyMember(tenantId: string, email: string): Promise<void>;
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
  /**
   * Etat de l'adresse dans CE restaurant: membre vivant (`deleted_at` nul, actif
   * ou desactive), membre retire (`deleted_at` pose), ou inconnue.
   */
  async function membershipState(
    tenantId: string,
    email: string,
  ): Promise<'none' | 'active' | 'removed'> {
    // Comparaison sur l'adresse NORMALISEE des deux cotes (minuscules, sans
    // espaces autour), en memoire: aucun motif, donc aucun joker a echapper
    // (contre-audit 2). La colonne garde la casse saisie a l'inscription
    // ("Jean@X.com"); la normaliser en base demanderait une migration et
    // toucherait l'index unique (tenant_id, email). L'equipe d'un restaurant
    // est petite: lire ses adresses est borne et sur.
    const target = normalizeEmail(email);
    const { data, error, count } = await supabase
      .from('admin_users')
      .select('id, email, deleted_at', { count: 'exact' })
      .eq('tenant_id', tenantId)
      .limit(MAX_TEAM_ROWS);
    if (error) {
      throw new ServiceError('Verification de l equipe impossible', 'INTERNAL', error);
    }
    // Contre-audit 3 et 4: une lecture partielle ne permet pas de conclure "non
    // retire". On ne suppose aucun plafond: le nombre EXACT de lignes est
    // compare au nombre recu. Ecart, nombre inconnu ou limite atteinte: refus
    // journalise.
    const received = (data ?? []).length;
    if (typeof count !== 'number' || count !== received || received >= MAX_TEAM_ROWS) {
      logger.error('Invitation: equipe lue en partie, membre retire non verifiable', {
        tenantId,
        total: count,
        recues: received,
      });
      throw new ServiceError(
        "Impossible de verifier l'equipe de ce restaurant. Contactez le support ATTABL.",
        'INTERNAL',
      );
    }
    const rows = (
      (data ?? []) as Array<{ id: string; email: string | null; deleted_at?: string | null }>
    ).filter((row) => normalizeEmail(row.email ?? '') === target);
    if (rows.some((row) => row.deleted_at == null)) return 'active';
    return rows.length > 0 ? 'removed' : 'none';
  }

  const REMOVED_AT_ACCEPT =
    'Votre compte a ete retire de ce restaurant. Contactez le support ATTABL.';

  return {
    /**
     * Refuse d'inviter une adresse qui est DEJA membre de ce restaurant (audit
     * 2026-11-10, C-072): l'invitation etait acceptee, souvent avec un autre
     * role que celui du membre, et creait un doublon dans l'equipe.
     *
     * Ne revele rien qu'on ne sache deja: l'invitant voit la liste de SON equipe.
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
      const state = await membershipState(tenantId, email);
      if (state === 'active') {
        throw new ServiceError(
          'Cette personne fait deja partie de votre equipe. Modifiez ses postes depuis la liste des membres.',
          'VALIDATION',
        );
      }
      if (state === 'removed') {
        throw memberRemovedError(
          "Cette adresse a ete retiree de votre equipe et ne peut pas etre reinvitee. Contactez le support ATTABL si c'est une erreur.",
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
        logger.error('createInvitation: expiration des invitations perimees impossible', {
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
          // `role` n'est pas ecrit: la base le projette depuis `postes`
          // (declencheur `aa_invitations_sync_postes`).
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
        throw new ServiceError("Erreur lors de la creation de l'invitation", 'INTERNAL', error);
      }

      return { invitation: invitation as Invitation, token };
    },

    async validateToken(token: string): Promise<Invitation> {
      // Lot 4: recherche par l'empreinte. Les liens e-mail partis avant (`?token=`)
      // la retrouvent aussi: la migration a calcule l'empreinte de leur jeton.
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
        throw new ServiceError('Invitation introuvable ou deja utilisee', 'NOT_FOUND');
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
        throw new ServiceError('Cette invitation a expire', 'VALIDATION');
      }

      return invitation as unknown as Invitation;
    },

    async acceptInvitation(input: AcceptInvitationInput): Promise<{ tenantSlug: string }> {
      const validated = await this.validateToken(input.token);
      // Un lien WhatsApp ne s'accepte pas par ce parcours: il passe par la
      // session (accept-link) ou devient d'abord une invitation par e-mail.
      if (validated.canal === 'lien' || !validated.email) {
        throw new ServiceError('Invitation introuvable ou deja utilisee', 'NOT_FOUND');
      }
      const invitation = { ...validated, email: validated.email };

      // B54: retire de ce restaurant depuis l'envoi de l'invitation -> refus
      // AVANT toute creation de compte. Rien ne reactive une ligne retiree.
      if ((await membershipState(invitation.tenant_id, invitation.email)) === 'removed') {
        throw memberRemovedError(REMOVED_AT_ACCEPT);
      }

      // Lot 4 (constat M7): l'invitant doit encore avoir le droit de faire
      // entrer ces postes. Controle AVANT toute creation de compte (M6); la base
      // le refait dans la transaction d'adhesion.
      if (!(await inviterStillAllows(supabase, invitation))) {
        await this.cancelInvitation(invitation.id).catch(() => undefined);
        throw new ServiceError(INVITER_NOT_ALLOWED_MESSAGE, 'CONFLICT', {
          reason: 'INVITER_NOT_ALLOWED',
        });
      }

      // Numero de contact saisi a l'acceptation: la procedure le recopie dans
      // la ligne du membre. Meilleur effort: un echec ne bloque pas l'adhesion.
      if (input.phone) {
        const { error: phoneError } = await supabase
          .from('invitations')
          .update({ telephone_contact: input.phone })
          .eq('id', invitation.id)
          .eq('tenant_id', invitation.tenant_id)
          .eq('status', 'pending');
        if (phoneError) {
          logger.warn('acceptInvitation: numero de contact non enregistre', {
            invitationId: invitation.id,
            error: phoneError.message,
          });
        }
      }

      let userId: string;
      // Compte cree par CETTE acceptation: supprime si l'adhesion echoue (M6).
      let createdUserId: string | null = null;

      // Resolution du compte existant, insensible a la casse. `.eq()` est
      // sensible a la casse en Postgres: une invitation "Victime@X.com" ne
      // retrouvait pas un compte enregistre "victime@x.com", et le flux
      // partait alors creer un compte qui existe deja. On essaie les deux
      // ecritures plutot qu'un `.ilike()`, dont les jokers % et _ seraient
      // interpretes et pourraient faire correspondre une AUTRE adresse.
      //
      // `.limit(1)` et PAS `.maybeSingle()` (reserve S1'): `admin_users` n'est
      // unique que par (tenant_id, email), donc un employe de deux restaurants
      // a DEUX lignes pour la meme adresse. `.maybeSingle()` renvoyait alors
      // PGRST116, l'erreur etait ignoree (seul `{ data }` etait destructure),
      // et l'employe partait sur la creation d'un compte qui existe deja: il ne
      // pouvait pas rejoindre un troisieme restaurant. L'erreur n'est plus
      // ignoree: une lecture impossible refuse (fail-closed) au lieu de
      // basculer silencieusement sur la creation de compte.
      //
      // Cette lecture ne decide plus de l'IDENTITE enrolee (voir R1'
      // ci-dessous): elle sert a choisir la branche et a reprendre le nom
      // d'affichage deja connu.
      const invitationEmail = normalizeEmail(invitation.email);
      const emailCandidates = Array.from(new Set([invitationEmail, invitation.email]));
      let existingAdminUser: { user_id: string; email: string; full_name: string | null } | null =
        null;
      for (const candidate of emailCandidates) {
        const { data, error: lookupError } = await supabase
          .from('admin_users')
          .select('user_id, email, full_name')
          .eq('email', candidate)
          .limit(1);
        if (lookupError) {
          logger.error('acceptInvitation: lecture des comptes existants impossible', {
            invitationId: invitation.id,
            tenantId: invitation.tenant_id,
            error: lookupError.message,
          });
          throw new ServiceError(
            'Impossible de verifier votre compte pour le moment. Reessayez plus tard.',
            'INTERNAL',
            lookupError,
          );
        }
        const row = (
          data as Array<{ user_id: string; email: string; full_name: string | null }>
        )[0];
        if (row) {
          existingAdminUser = row;
          break;
        }
      }

      // SECURITE (refutation R1' du contre-audit LOT 4). Une session dont
      // l'adresse VERIFIEE cote serveur est celle de l'invitation prouve deux
      // choses d'un coup: le consentement du titulaire, ET l'identite du compte
      // a rattacher. On enrole donc `authenticatedUserId`, jamais le `user_id`
      // du miroir. Effet de bord voulu: une personne dont le miroir a divergee
      // de son compte auth (adresse corrigee, confirmation jamais cliquee)
      // redevient invitable - avant, aucune invitation ne pouvait aboutir pour
      // elle, ni a son ancienne adresse ni a la nouvelle.
      const sessionProvesInvitee =
        !!input.authenticatedEmail &&
        !!input.authenticatedUserId &&
        normalizeEmail(input.authenticatedEmail) === invitationEmail;

      if (sessionProvesInvitee) {
        userId = input.authenticatedUserId as string;
      } else if (existingAdminUser) {
        // SECURITE (refutation R1 du contre-audit LOT 2). La possession du
        // jeton NE PROUVE PAS le consentement du titulaire: l'invitant lit le
        // jeton de l'invitation qu'il vient de creer (la politique RLS
        // "tenant_admins_can_view_invitations" lui ouvre la ligne entiere,
        // colonne token comprise, tant que la migration 20261104000000 n'est
        // pas appliquee). Sans ce controle, il acceptait a la place de la
        // victime et obtenait une ligne admin_users sur le compte auth d'un
        // tiers - exactement la faille que le premier correctif croyait avoir
        // fermee.
        //
        // Pour un compte qui existe DEJA, la seule preuve de consentement que
        // l'invitant ne detient pas est une session authentifiee portant
        // l'adresse invitee (traitee au-dessus). On arrive donc ici sans cette
        // preuve: refus. Le parcours d'un NOUVEL employe n'est pas touche
        // (branche else): aucun compte existant n'y est enrole, et le jeton
        // recu par email reste la preuve que l'adresse lui appartient.
        logger.warn('acceptInvitation: acceptation refusee, session du titulaire absente', {
          invitationId: invitation.id,
          tenantId: invitation.tenant_id,
          sessionPresente: Boolean(input.authenticatedEmail),
        });
        throw new ServiceError(
          "Pour rejoindre cette equipe, connectez-vous avec l'adresse qui a recu l'invitation.",
          'UNAUTHORIZED',
        );
      } else {
        if (!input.password || !input.fullName) {
          throw new ServiceError('Nom et mot de passe requis pour un nouveau compte', 'VALIDATION');
        }

        // C'est TOUTE la securite de cette branche (reserve S3 du contre-audit
        // LOT 6): GoTrue doit REFUSER `createUser` sur une adresse deja
        // enregistree. On arrive ici quand AUCUNE ligne miroir ne porte
        // l'adresse de l'invitation; si GoTrue renvoyait le compte existant,
        // `userId` ci-dessous serait le compte d'un TIERS. MESURE du 2026-12-05
        // (lot 4, constat M6), GoTrue v2.186.0 sur base jetable: deuxieme
        // `POST /admin/users` a la meme adresse -> 422 `email_exists`, y compris
        // avec une autre casse; temoin: une adresse neuve -> 200. Le refus
        // laisse `createdUserId` nul: la compensation ci-dessous ne supprime
        // donc jamais un compte qui existait avant.
        const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
          email: invitation.email,
          password: input.password,
          email_confirm: true,
          user_metadata: { full_name: input.fullName },
        });

        if (authError || !authUser.user) {
          // SECURITE (reserve S2'): le message brut de GoTrue ("A user with
          // this email address has already been registered") etait restitue au
          // client par accept/route.ts. Sur un chemin atteignable avec le seul
          // jeton, c'est le meme oracle d'enumeration de comptes que le lot
          // precedent a ferme dans admin.ts. Message generique au client,
          // detail cote serveur (sans PII: ni l'adresse, ni le nom).
          logger.error('acceptInvitation: creation du compte auth refusee', {
            invitationId: invitation.id,
            tenantId: invitation.tenant_id,
            error: authError?.message,
          });
          throw new ServiceError(
            'Impossible de creer le compte pour le moment. Reessayez plus tard.',
            'INTERNAL',
            authError,
          );
        }

        userId = authUser.user.id;
        createdUserId = userId;
      }

      // Nom affiche du membre (reserve S6'): a l'adhesion par session il n'y a
      // pas de formulaire, donc pas de `fullName`. Le nom est pourtant connu -
      // il est dans la ligne miroir qu'on vient de lire. Sans cela, le membre
      // apparaissait dans la liste d'equipe sous son adresse email.
      const memberName = input.fullName || existingAdminUser?.full_name || invitation.email;

      const { data, error } = await supabase.rpc('accept_invitation_membership', {
        p_invitation_id: invitation.id,
        p_user_id: userId,
        p_full_name: memberName,
      });

      const refusal = error ? null : membershipError(data);
      if ((error || refusal) && createdUserId) {
        // Compensation (constat M6): le compte vient d'etre cree pour cette
        // acceptation et l'adhesion a echoue. Sans cela il restait sans
        // restaurant, et l'adresse passait pour "deja utilisee".
        const { error: deleteError } = await supabase.auth.admin.deleteUser(createdUserId);
        if (deleteError) {
          logger.error('acceptInvitation: compte orphelin non supprime', {
            invitationId: invitation.id,
            error: deleteError.message,
          });
        } else {
          logger.warn('acceptInvitation: compte cree supprime apres echec de l adhesion', {
            invitationId: invitation.id,
          });
        }
      }
      if (refusal === 'INVITATION_EXPIRED') {
        throw new ServiceError('Cette invitation a expire', 'VALIDATION');
      }
      if (refusal === 'INVITER_NOT_ALLOWED') {
        throw new ServiceError(INVITER_NOT_ALLOWED_MESSAGE, 'CONFLICT', {
          reason: 'INVITER_NOT_ALLOWED',
        });
      }
      if (refusal) {
        logger.error('acceptInvitation: refus inattendu de la base', {
          invitationId: invitation.id,
          code: refusal,
        });
        throw new ServiceError(
          'Impossible de vous ajouter a ce restaurant pour le moment. Reessayez plus tard.',
          'INTERNAL',
        );
      }

      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('INVITATION_EXPIRED')) {
          throw new ServiceError('Cette invitation a expire', 'VALIDATION', error);
        }
        if (msg.includes('INVITATION_NOT_FOUND')) {
          throw new ServiceError('Invitation introuvable ou deja utilisee', 'NOT_FOUND', error);
        }
        // B54: retrait survenu entre la verification ci-dessus et l'adhesion.
        // L'INSERT de la procedure heurte l'index unique (tenant_id, email): on
        // relit pour dire la vraie raison au lieu d'une erreur technique.
        if (
          error.code === '23505' &&
          (await membershipState(invitation.tenant_id, invitation.email)) === 'removed'
        ) {
          throw memberRemovedError(REMOVED_AT_ACCEPT, error);
        }
        // SECURITE (reserve S2'): meme oracle que ci-dessus - le texte complet
        // d'une violation de contrainte Postgres (nom d'index, colonne) etait
        // renvoye au client. Generique au client, detail cote serveur.
        logger.error('acceptInvitation: adhesion au restaurant refusee par la base', {
          invitationId: invitation.id,
          tenantId: invitation.tenant_id,
          error: msg,
        });
        throw new ServiceError(
          'Impossible de vous ajouter a ce restaurant pour le moment. Reessayez plus tard.',
          'INTERNAL',
          error,
        );
      }

      // L'equipe, et le proprietaire quand l'invitant n'est pas lui (lot 4).
      // Non bloquant: une notification en echec n'annule pas l'adhesion.
      await notifyMemberJoined(supabase, {
        tenantId: invitation.tenant_id,
        memberName,
        memberEmail: invitation.email,
        postes: invitation.postes,
        invitedBy: invitation.invited_by,
      });

      const row = data as { tenantSlug?: string } | null;
      return { tenantSlug: row?.tenantSlug ?? '' };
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
          "Cette invitation n'est plus en attente (deja acceptee ou annulee).",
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
          "Cette invitation n'est plus en attente (deja acceptee ou annulee).",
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
