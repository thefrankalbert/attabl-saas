import type { SupabaseClient } from '@supabase/supabase-js';

import { logger } from '@/lib/logger';
import { posteLabelFr } from './email.templates';

interface MemberJoined {
  tenantId: string;
  /** Nom affiche du nouveau membre (repli : son adresse). */
  memberName: string;
  memberEmail: string;
  postes: readonly string[];
  /** `admin_users.id` de l'invitant ; nul si son compte a ete supprime. */
  invitedBy: string | null;
}

/**
 * Notifications d'arrivee d'un membre (lot 4, conception A.5).
 *
 * 1. Toute l'equipe : "Awa a rejoint votre equipe." (existant).
 * 2. Le PROPRIETAIRE, quand l'invitant n'est pas lui : nom, adresse, postes et
 *    nom de l'invitant. C'est l'attenuation du lien transfere ou consomme par
 *    un second compte de l'invitant (contre-audit v2, N5) : le proprietaire
 *    voit qui est entre et par qui, et peut le retirer en un clic.
 *
 * Meilleur effort : une notification en echec ne bloque jamais l'adhesion.
 */
export async function notifyMemberJoined(
  supabase: SupabaseClient,
  joined: MemberJoined,
): Promise<void> {
  const { error } = await supabase.from('notifications').insert({
    tenant_id: joined.tenantId,
    user_id: null,
    type: 'success',
    title: 'Nouveau membre',
    body: `${joined.memberName} a rejoint votre équipe.`,
    read: false,
  });
  if (error) {
    logger.warn('Invitation: notification d equipe non enregistree', {
      tenantId: joined.tenantId,
      error: error.message,
    });
  }

  try {
    await notifyOwner(supabase, joined);
  } catch (err) {
    logger.warn('Invitation: notification au propriétaire impossible', {
      tenantId: joined.tenantId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Notification au proprietaire quand l'invitant n'est pas lui. */
async function notifyOwner(supabase: SupabaseClient, joined: MemberJoined): Promise<void> {
  const { data: rows, error: readError } = await supabase
    .from('admin_users')
    .select('id, user_id, full_name, postes')
    .eq('tenant_id', joined.tenantId)
    .is('deleted_at', null)
    // Invitant efface : on ne lit que le proprietaire (`id.eq.null` casserait
    // le filtre) et la notification le nomme "un membre de l equipe".
    .or(joined.invitedBy ? `id.eq.${joined.invitedBy},postes.cs.{owner}` : 'postes.cs.{owner}');
  if (readError) {
    logger.warn('Invitation: proprietaire non lu, notification non envoyee', {
      tenantId: joined.tenantId,
      error: readError.message,
    });
    return;
  }
  const members = (rows ?? []) as Array<{
    id: string;
    user_id: string | null;
    full_name: string | null;
    postes: string[] | null;
  }>;
  const owner = members.find((row) => (row.postes ?? []).includes('owner'));
  const inviter = members.find((row) => row.id === joined.invitedBy);
  if (!owner?.user_id || owner.id === joined.invitedBy) return;

  const postes = joined.postes.map(posteLabelFr).join(', ');
  const inviterName = inviter?.full_name?.trim() || "un membre de l'équipe";
  const { error: ownerError } = await supabase.from('notifications').insert({
    tenant_id: joined.tenantId,
    user_id: owner.user_id,
    type: 'info',
    title: 'Nouveau membre',
    body: `${joined.memberName} (${joined.memberEmail}) a rejoint l'équipe comme ${postes}, invité par ${inviterName}.`,
    read: false,
  });
  if (ownerError) {
    logger.warn('Invitation: notification au propriétaire non enregistrée', {
      tenantId: joined.tenantId,
      error: ownerError.message,
    });
  }
}
