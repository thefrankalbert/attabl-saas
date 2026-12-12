import type { PermissionMap, StaffPoste } from '@/types/permission.types';

type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'cancelled';

/** `email` : invitation envoyee dans une boite ; `lien` : lien remis par WhatsApp. */
type InvitationCanal = 'email' | 'lien';

/**
 * Ligne d'invitation telle que le serveur la lit. Ni le jeton ni son empreinte
 * n'y figurent : le jeton brut n'est rendu qu'une fois, a la creation, par le
 * service (lot 4, conception A.8).
 */
export interface Invitation {
  id: string;
  tenant_id: string;
  canal: InvitationCanal;
  /** Nul pour une invitation par lien tant que l'employe n'a pas donne d'adresse. */
  email: string | null;
  /** Prenom saisi par le gerant pour reconnaitre le lien (facultatif). */
  prenom_prevu: string | null;
  postes: StaffPoste[];
  permission_overrides: PermissionMap | null;
  /** Nul quand le compte de l invitant a ete supprime (migration 20261205220000). */
  invited_by: string | null;
  expires_at: string;
  status: InvitationStatus;
  created_at: string;
  accepted_at: string | null;
}

/** Une invitation et son jeton brut, rendu une seule fois a la route d'envoi. */
export interface IssuedInvitation {
  invitation: Invitation;
  token: string;
}
