import type { SupabaseClient } from '@supabase/supabase-js';
import { loadPosteOverrides } from '@/lib/auth/member-rights';
import { canSeeNewOrder, orderLandingPath } from '@/lib/auth/order-landing-path';
import {
  getEffectiveLevels,
  getFailClosedLevels,
  toPermissionMap,
  toPostes,
} from '@/lib/permissions';
import { POSTE_CODES } from '@/types/permission.types';

/**
 * Destinataires du push "nouvelle commande" (lot 2 des roles, C.6).
 *
 * Avant, le push partait a TOUS les membres vivants. Il ne part plus qu'a ceux
 * dont les droits EFFECTIFS permettent de voir la commande, groupes par la page
 * que l'alerte ouvre (`orderLandingPath`). Cle : le chemin ; valeur : les
 * `admin_users.id` a prevenir.
 *
 * Client de service (lecture de toute l'equipe). Echec ferme : si les reglages
 * du restaurant sont illisibles, seuls le proprietaire et les reglages par
 * personne comptent ; si l'equipe est illisible, personne.
 */
export async function loadOrderPushAudience(
  admin: SupabaseClient,
  tenantId: string,
): Promise<Map<string, string[]>> {
  const audience = new Map<string, string[]>();
  const { data, error } = await admin
    .from('admin_users')
    .select('id, postes, permission_overrides')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .is('deleted_at', null);
  if (error || !data) return audience;

  const { overrides, failed } = await loadPosteOverrides(admin, tenantId, POSTE_CODES);
  for (const row of data as { id: string; postes: unknown; permission_overrides: unknown }[]) {
    const member = {
      postes: toPostes(row.postes),
      permission_overrides: toPermissionMap(row.permission_overrides),
    };
    const levels = failed ? getFailClosedLevels(member) : getEffectiveLevels(member, overrides);
    if (!canSeeNewOrder(levels)) continue;
    const path = orderLandingPath(levels);
    const group = audience.get(path);
    if (group) group.push(row.id);
    else audience.set(path, [row.id]);
  }
  return audience;
}
