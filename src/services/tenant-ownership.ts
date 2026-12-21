import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';

/** Tables multi-restaurant portant directement `tenant_id`, controlees avant ecriture. */
export type TenantOwnedTable = 'menus' | 'menu_items' | 'categories' | 'cash_sessions';

/**
 * Garde d'appartenance (patron de assertVenueOwnedByTenant, table-config.guards.ts) :
 * la ligne `id` doit appartenir au restaurant verifie, sinon NOT_FOUND. Un id
 * recu du client ne sert jamais de cible d'ecriture dans un autre restaurant,
 * meme si la base le refuserait aussi (declencheurs `*_same_tenant`, RPC).
 */
export async function assertOwnedByTenant(
  supabase: SupabaseClient,
  table: TenantOwnedTable,
  id: string,
  tenantId: string,
  notFoundMessage: string,
): Promise<void> {
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (error) {
    logger.error('Erreur verification appartenance', { table, error: error.message });
    throw new ServiceError('Erreur verification appartenance', 'INTERNAL', error);
  }
  if (!data) {
    throw new ServiceError(notFoundMessage, 'NOT_FOUND');
  }
}
