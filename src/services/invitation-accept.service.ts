import type { SupabaseClient } from '@supabase/supabase-js';

import { ServiceError } from './errors';
import { inviterStillAllows } from './invitation-rights';
import { notifyMemberJoined } from './invitation-notify';
import {
  INVITER_CHECK_UNAVAILABLE_MESSAGE,
  INVITER_NOT_ALLOWED_MESSAGE,
  membershipError,
} from './invitation-shared';
import { memberRemovedError, membershipState, normalizeEmail } from './invitation-membership';
import { logger } from '@/lib/logger';
import { weakPasswordRefusal } from '@/lib/auth/weak-password';
import { isSeatLimitError, SEAT_LIMIT_INVITEE_MESSAGE } from './plan-enforcement.service';
import type { Invitation } from '@/types/invitation.types';

/**
 * Acceptation d'une invitation par E-MAIL (extrait d'`invitation.service.ts`,
 * audit PR #550 M6, sans changement de comportement). Le service d'invitation
 * garde `acceptInvitation` dans son interface et lui delegue.
 */

export interface AcceptInvitationInput {
  token: string;
  fullName?: string;
  password?: string;
  /**
   * Email de la session authentifiee qui accepte, verifie cote serveur par
   * `auth.getUser()` dans la route. Jamais fourni par le client. Exige quand
   * l'adresse invitee possede deja un compte (voir acceptEmailInvitation).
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

/** Ce que l'acceptation emprunte au service d'invitation (lecture et annulation). */
interface InvitationLookup {
  validateToken(token: string): Promise<Invitation>;
  cancelInvitation(invitationId: string): Promise<void>;
}

type EmailInvitation = Invitation & { email: string };

const REMOVED_AT_ACCEPT =
  'Votre compte a été retiré de ce restaurant. Contactez le support ATTABL.';

const MEMBERSHIP_UNAVAILABLE_MESSAGE =
  'Impossible de vous ajouter à ce restaurant pour le moment. Réessayez plus tard.';

interface AcceptingAccount {
  userId: string;
  /** Compte cree par CETTE acceptation: supprime si l'adhesion echoue (M6). */
  createdUserId: string | null;
  /** Nom deja connu par la ligne miroir de l'adresse (repli du nom affiche). */
  knownFullName: string | null;
}

/**
 * Choisit le compte a enroler : celui de la session qui prouve l'adresse, sinon
 * refus si l'adresse a deja un compte, sinon creation d'un compte neuf.
 */
async function resolveAcceptingAccount(
  supabase: SupabaseClient,
  input: AcceptInvitationInput,
  invitation: EmailInvitation,
): Promise<AcceptingAccount> {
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
  // et l'employé partait sur la création d'un compte qui existe deja: il ne
  // pouvait pas rejoindre un troisieme restaurant. L'erreur n'est plus
  // ignoree: une lecture impossible refuse (fail-closed) au lieu de
  // basculer silencieusement sur la creation de compte.
  //
  // Cette lecture ne decide plus de l'IDENTITE enrolee (voir R1'
  // ci-dessous): elle sert a choisir la branche et a reprendre le nom
  // d'affichage deja connu.
  const invitationEmail = normalizeEmail(invitation.email);
  const emailCandidates = Array.from(new Set([invitationEmail, invitation.email]));
  let existingAdminUser: { user_id: string; email: string; full_name: string | null } | null = null;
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
        'Impossible de vérifier votre compte pour le moment. Réessayez plus tard.',
        'INTERNAL',
        lookupError,
      );
    }
    const row = (data as Array<{ user_id: string; email: string; full_name: string | null }>)[0];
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
    return {
      userId: input.authenticatedUserId as string,
      createdUserId: null,
      knownFullName: existingAdminUser?.full_name ?? null,
    };
  }

  if (existingAdminUser) {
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
    // (branche suivante): aucun compte existant n'y est enrole, et le jeton
    // recu par email reste la preuve que l'adresse lui appartient.
    logger.warn('acceptInvitation: acceptation refusée, session du titulaire absente', {
      invitationId: invitation.id,
      tenantId: invitation.tenant_id,
      sessionPresente: Boolean(input.authenticatedEmail),
    });
    throw new ServiceError(
      "Pour rejoindre cette équipe, connectez-vous avec l'adresse qui a reçu l'invitation (Google ou mot de passe), puis rouvrez le lien.",
      'UNAUTHORIZED',
    );
  }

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
  // laisse `createdUserId` nul: la compensation ne supprime donc jamais un
  // compte qui existait avant.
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
    // jeton, c'est le même oracle d'enumeration de comptes que le lot
    // precedent a ferme dans admin.ts. Message generique au client,
    // detail cote serveur (sans PII: ni l'adresse, ni le nom).
    const weak = weakPasswordRefusal(authError);
    const refusalContext = {
      invitationId: invitation.id,
      tenantId: invitation.tenant_id,
      error: authError?.message,
    };
    if (weak) logger.warn('acceptInvitation: mot de passe refusé', refusalContext);
    else logger.error('acceptInvitation: création du compte auth refusée', refusalContext);
    // Adresse deja enregistree sans ligne de membre (ex. un compte Google cree
    // puis abandonne, audit PR #550 F1) : le porteur du jeton recu dans SA boite
    // sait quoi faire, et c'est le meme message que la branche "compte existant"
    // ci-dessus (aucune information de plus). Le texte brut de GoTrue ne sort pas.
    // Refus du mot de passe (GoTrue teste l'adresse avant: pas d'oracle ici).
    if (weak) {
      throw new ServiceError('Mot de passe refusé', 'VALIDATION', {
        reason: 'WEAK_PASSWORD',
        pwned: weak.pwned,
      });
    }
    if (authError?.code === 'email_exists' || authError?.code === 'user_already_exists') {
      throw new ServiceError(
        "Pour rejoindre cette équipe, connectez-vous avec l'adresse qui a reçu l'invitation (Google ou mot de passe), puis rouvrez le lien.",
        'UNAUTHORIZED',
      );
    }
    throw new ServiceError(
      'Impossible de créer le compte pour le moment. Réessayez plus tard.',
      'INTERNAL',
      authError,
    );
  }

  return { userId: authUser.user.id, createdUserId: authUser.user.id, knownFullName: null };
}

/**
 * Compensation (constat M6): le compte vient d'etre cree pour cette
 * acceptation et l'adhesion a echoue. Sans cela il restait sans restaurant, et
 * l'adresse passait pour "deja utilisee".
 */
async function compensateCreatedAccount(
  supabase: SupabaseClient,
  invitation: EmailInvitation,
  createdUserId: string,
): Promise<void> {
  const { error: deleteError } = await supabase.auth.admin.deleteUser(createdUserId);
  if (deleteError) {
    logger.error('acceptInvitation: compte orphelin non supprime', {
      invitationId: invitation.id,
      error: deleteError.message,
    });
  } else {
    logger.warn("acceptInvitation: compte créé supprimé après échec de l'adhésion", {
      invitationId: invitation.id,
    });
  }
}

/** Traduit un refus de `accept_invitation_membership` (jsonb ou Postgres) en ServiceError. */
async function throwMembershipFailure(
  supabase: SupabaseClient,
  invitation: EmailInvitation,
  error: { code?: string; message?: string } | null,
  refusal: string | null,
): Promise<void> {
  if (refusal === 'INVITATION_EXPIRED') {
    throw new ServiceError('Cette invitation a expiré', 'VALIDATION');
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
    throw new ServiceError(MEMBERSHIP_UNAVAILABLE_MESSAGE, 'INTERNAL');
  }

  if (error) {
    const msg = error.message ?? '';
    if (msg.includes('INVITATION_EXPIRED')) {
      throw new ServiceError('Cette invitation a expiré', 'VALIDATION', error);
    }
    if (msg.includes('INVITATION_NOT_FOUND')) {
      throw new ServiceError('Invitation introuvable ou déjà utilisée', 'NOT_FOUND', error);
    }
    // B75: la derniere place a ete prise entre la verification et l'adhesion.
    if (isSeatLimitError(error)) {
      throw new ServiceError(SEAT_LIMIT_INVITEE_MESSAGE, 'CONFLICT', error);
    }
    // B54: retrait survenu entre la verification et l'adhesion. L'INSERT de la
    // procedure heurte l'index unique (tenant_id, email): on relit pour dire la
    // vraie raison au lieu d'une erreur technique.
    if (
      error.code === '23505' &&
      (await membershipState(supabase, invitation.tenant_id, invitation.email)) === 'removed'
    ) {
      throw memberRemovedError(REMOVED_AT_ACCEPT, error);
    }
    // SECURITE (reserve S2'): meme oracle que plus haut - le texte complet
    // d'une violation de contrainte Postgres (nom d'index, colonne) etait
    // renvoye au client. Generique au client, detail cote serveur.
    logger.error('acceptInvitation: adhésion au restaurant refusée par la base', {
      invitationId: invitation.id,
      tenantId: invitation.tenant_id,
      error: msg,
    });
    throw new ServiceError(MEMBERSHIP_UNAVAILABLE_MESSAGE, 'INTERNAL', error);
  }
}

export async function acceptEmailInvitation(
  supabase: SupabaseClient,
  input: AcceptInvitationInput,
  service: InvitationLookup,
): Promise<{ tenantSlug: string }> {
  const validated = await service.validateToken(input.token);
  // Un lien WhatsApp ne s'accepte pas par ce parcours: il passe par la
  // session (accept-link) ou devient d'abord une invitation par e-mail.
  if (validated.canal === 'lien' || !validated.email) {
    throw new ServiceError('Invitation introuvable ou déjà utilisée', 'NOT_FOUND');
  }
  const invitation: EmailInvitation = { ...validated, email: validated.email };
  // B54: retire de ce restaurant depuis l'envoi de l'invitation -> refus
  // AVANT toute creation de compte. Rien ne reactive une ligne retiree.
  if ((await membershipState(supabase, invitation.tenant_id, invitation.email)) === 'removed') {
    throw memberRemovedError(REMOVED_AT_ACCEPT);
  }

  // Lot 4 (constat M7): l'invitant doit encore avoir le droit de faire
  // entrer ces postes. Controle AVANT toute creation de compte (M6); la base
  // le refait dans la transaction d'adhesion.
  const verdict = await inviterStillAllows(supabase, invitation);
  if (verdict === 'unknown') {
    // Panne de lecture : on ne detruit rien, l'invitation reste utilisable.
    throw new ServiceError(INVITER_CHECK_UNAVAILABLE_MESSAGE, 'INTERNAL', {
      reason: 'INVITER_CHECK_UNAVAILABLE',
    });
  }
  if (verdict === 'denied') {
    await service.cancelInvitation(invitation.id).catch(() => undefined);
    throw new ServiceError(INVITER_NOT_ALLOWED_MESSAGE, 'CONFLICT', {
      reason: 'INVITER_NOT_ALLOWED',
    });
  }

  const account = await resolveAcceptingAccount(supabase, input, invitation);

  // Nom affiche du membre (reserve S6'): a l'adhesion par session il n'y a
  // pas de formulaire, donc pas de `fullName`. Le nom est pourtant connu -
  // il est dans la ligne miroir qu'on vient de lire. Sans cela, le membre
  // apparaissait dans la liste d'equipe sous son adresse email.
  const memberName = input.fullName || account.knownFullName || invitation.email;

  const { data, error } = await supabase.rpc('accept_invitation_membership', {
    p_invitation_id: invitation.id,
    p_user_id: account.userId,
    p_full_name: memberName,
  });

  const refusal = error ? null : membershipError(data);
  if ((error || refusal) && account.createdUserId) {
    await compensateCreatedAccount(supabase, invitation, account.createdUserId);
  }
  await throwMembershipFailure(supabase, invitation, error, refusal);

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
}
