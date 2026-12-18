import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';

import { readTenantSlug } from '@/lib/auth/tenant-header';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveLiveMember, type LiveMember } from '@/lib/auth/resolve-admin-permission';
import { tenantLockResponse } from '@/lib/billing/tenant-lock-response';
import { loadPosteOverrides } from '@/lib/auth/member-rights';
import { canGrantPostes } from '@/lib/auth/poste-authority';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { createPlanEnforcementService, isAdminSeat } from '@/services/plan-enforcement.service';
import type { Tenant } from '@/types/admin.types';
import type { PermissionMap, StaffPoste } from '@/types/permission.types';

export type InvitationCreationGuard =
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      tenantId: string;
      actor: LiveMember;
      adminClient: SupabaseClient;
    };

/**
 * Controles communs a la creation d'une invitation, par e-mail
 * (POST /api/invitations) ou par lien WhatsApp (POST /api/invitations/link),
 * pour que les deux chemins ne divergent jamais. Dans cet ordre :
 *
 *   1. restaurant gere = celui de l'en-tete pose par le middleware ;
 *   2. droit `team.manage` en entier, membre VIVANT de ce restaurant ;
 *   3. coupure du restaurant (inviter est une ecriture) ;
 *   4. reglage par personne : proprietaire seul (decision du 2026-11-09) ;
 *   5. on ne donne pas un droit qu'on n'a pas (`canGrantPostes`, avec les
 *      reglages du restaurant lus en ECHEC FERME) ;
 *   6. limites du plan (code `PLAN_LIMIT` pour le bandeau de l'ecran Equipe).
 */
export async function guardInvitationCreation(
  supabase: SupabaseClient,
  userId: string,
  postes: StaffPoste[],
  permissionOverrides: PermissionMap | undefined,
): Promise<InvitationCreationGuard> {
  const deny = (error: string, status: number): InvitationCreationGuard => ({
    ok: false,
    response: NextResponse.json({ error }, { status }),
  });

  // Never derive the tenant from admin_users by user_id alone - it breaks for
  // multi-tenant owners and is ambiguous about which tenant to invite to.
  const tenantSlug = readTenantSlug(await headers()).slug;
  if (!tenantSlug) return deny('Tenant non identifié', 400);
  const { data: currentTenant } = await supabase
    .from('tenants')
    .select('id')
    .eq('slug', tenantSlug)
    .single();
  if (!currentTenant) return deny('Tenant non trouvé', 404);

  const actor = await resolveLiveMember(supabase, userId, currentTenant.id);
  if (!actor || actor.levels['team.manage'] !== 'full') return deny('Accès refusé', 403);

  const locked = await tenantLockResponse(currentTenant.id);
  if (locked) return { ok: false, response: locked };

  if (permissionOverrides && !actor.isOwner) return deny('Accès refusé', 403);

  const tenantId = currentTenant.id as string;
  const adminClient = createAdminClient();

  const { overrides, failed } = await loadPosteOverrides(adminClient, tenantId, postes);
  if (failed || !canGrantPostes(actor.levels, postes, overrides)) {
    return deny('Accès refusé', 403);
  }

  const { data: tenant } = await adminClient
    .from('tenants')
    .select(
      'id, name, slug, subscription_plan, subscription_status, trial_ends_at, is_active, created_at',
    )
    .eq('id', tenantId)
    .single();

  if (tenant) {
    const enforcement = createPlanEnforcementService(adminClient);
    // Siege d'administrateur ou de personnel: regle `isAdminSeat` (G.a).
    try {
      if (isAdminSeat(postes)) {
        await enforcement.canAddAdmin(tenant as Tenant, { countPendingInvitations: true });
      } else {
        await enforcement.canAddStaff(tenant as Tenant, { countPendingInvitations: true });
      }
    } catch (limitError) {
      // Limite du plan: les membres deja presents ne sont jamais touches, seul
      // l'ajout est refuse.
      if (limitError instanceof ServiceError && limitError.code === 'VALIDATION') {
        return {
          ok: false,
          response: NextResponse.json(
            { error: limitError.message, code: 'PLAN_LIMIT' },
            { status: serviceErrorToStatus(limitError.code) },
          ),
        };
      }
      throw limitError;
    }
  }

  return { ok: true, tenantId, actor, adminClient };
}
