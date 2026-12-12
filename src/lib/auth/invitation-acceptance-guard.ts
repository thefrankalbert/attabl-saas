import type { SupabaseClient } from '@supabase/supabase-js';

import { ServiceError } from '@/services/errors';
import { createPlanEnforcementService, isAdminSeat } from '@/services/plan-enforcement.service';
import type { Tenant } from '@/types/admin.types';

/**
 * Le restaurant peut-il recevoir ce membre ? Partage par les deux chemins
 * d'acceptation (e-mail : /api/invitations/accept ; lien : accept-link).
 *
 * Echec ferme (revue L022, A24) : sans le restaurant, les limites du plan
 * etaient sautees et l'acceptation continuait. Un restaurant ferme ou suspendu
 * ne gagne pas de membre avec une invitation emise avant. Leve `ServiceError`.
 */
export async function assertTenantAcceptsMember(
  adminClient: SupabaseClient,
  tenantId: string,
  postes: readonly string[],
): Promise<void> {
  const { data: tenant, error: tenantError } = await adminClient
    .from('tenants')
    .select(
      'id, name, slug, subscription_plan, subscription_status, trial_ends_at, is_active, created_at',
    )
    .eq('id', tenantId)
    .single();

  if (tenantError || !tenant) {
    throw new ServiceError(
      'Impossible de vérifier le restaurant. Réessayez dans un instant.',
      'INTERNAL',
      tenantError,
    );
  }
  if (tenant.is_active === false) {
    throw new ServiceError("Ce restaurant n'accepte plus de nouveaux membres.", 'CONFLICT');
  }

  const enforcement = createPlanEnforcementService(adminClient);
  // Siege d'administrateur ou de personnel: regle `isAdminSeat` (G.a). Une
  // invitation ne porte jamais `owner`: c'est un siege de personnel tant que
  // le gerant compte comme personnel.
  if (isAdminSeat(postes)) {
    await enforcement.canAddAdmin(tenant as Tenant);
  } else {
    await enforcement.canAddStaff(tenant as Tenant);
  }
}
