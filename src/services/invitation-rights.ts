import type { SupabaseClient } from '@supabase/supabase-js';

import { logger } from '@/lib/logger';
import { loadPosteOverrides } from '@/lib/auth/member-rights';
import { canManageInvitationRights } from '@/lib/auth/poste-authority';
import { getEffectiveLevels, isOwner, toPermissionMap, toPostes } from '@/lib/permissions';
import type { Invitation } from '@/types/invitation.types';

/**
 * L'invitation reste-t-elle dans les droits de son invitant, AU MOMENT de
 * l'acceptation ? (lot 4, conception A.5 et A.7, constat M7.)
 *
 * Un gerant retrogade, desactive ou retire apres l'envoi ne fait plus entrer
 * personne. Meme regle que pour DONNER des postes (`canManageInvitationRights`)
 * : `team.manage` en entier, et aucun droit donne par l'invitation (postes,
 * reglages du restaurant par poste, reglage par personne) au-dessus des siens.
 *
 * C'est la copie applicative du controle fait EN BASE dans la transaction
 * d'adhesion (`private.invitation_dans_les_droits_de_l_invitant`) : elle sert a
 * refuser AVANT toute creation de compte.
 *
 * TROIS issues, pas deux (audit PR #550 M2) : `denied` (l'invitant n'a plus le
 * droit : refus metier, l'invitation est annulee), `unknown` (une lecture est
 * en panne : refus technique REESSAYABLE, l'invitation et le compte restent
 * intacts) et `allowed`. Une panne passagere ne detruit rien ; la base reste de
 * toute facon l'arbitre dans la transaction d'adhesion.
 */
export type InviterVerdict = 'allowed' | 'denied' | 'unknown';

export async function inviterStillAllows(
  supabase: SupabaseClient,
  invitation: Pick<
    Invitation,
    'id' | 'tenant_id' | 'invited_by' | 'postes' | 'permission_overrides'
  >,
): Promise<InviterVerdict> {
  // Invitant efface : la suppression de son compte met invited_by a NULL
  // (migration 20261205220000). Refus metier, comme un invitant retire ; sans
  // cette garde, `.eq('id', null)` echouait en lecture et rendait 'unknown'.
  if (invitation.invited_by == null) return 'denied';
  const { data, error } = await supabase
    .from('admin_users')
    .select('id, postes, permission_overrides, is_active, deleted_at')
    .eq('id', invitation.invited_by)
    .eq('tenant_id', invitation.tenant_id)
    .maybeSingle();
  if (error) {
    logger.error("Invitation: lecture de l'invitant impossible (refus reessayable)", {
      invitationId: invitation.id,
      error: error.message,
    });
    return 'unknown';
  }
  const row = data as {
    postes: unknown;
    permission_overrides: unknown;
    is_active: boolean | null;
    deleted_at: string | null;
  } | null;
  if (!row || row.is_active !== true || row.deleted_at != null) return 'denied';

  const inviter = {
    postes: toPostes(row.postes),
    permission_overrides: toPermissionMap(row.permission_overrides),
  };
  const invited = {
    postes: toPostes(invitation.postes),
    permission_overrides: toPermissionMap(invitation.permission_overrides),
  };
  const { overrides, failed } = await loadPosteOverrides(supabase, invitation.tenant_id, [
    ...inviter.postes,
    ...invited.postes,
  ]);
  if (failed) return 'unknown';

  return canManageInvitationRights(
    { isOwner: isOwner(inviter), levels: getEffectiveLevels(inviter, overrides) },
    getEffectiveLevels(invited, overrides),
  )
    ? 'allowed'
    : 'denied';
}
