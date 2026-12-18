import type { SupabaseClient } from '@supabase/supabase-js';
import { getPlanLimits, isTrialActive, type PlanLimits } from '@/lib/plans/features';
import type { Tenant } from '@/types/admin.types';
import type { SubscriptionStatus } from '@/types/billing';
import { ServiceError } from './errors';

/**
 * C-080: pendant l'essai, le restaurant a les limites de l'offre Business, mais
 * les messages citaient son plan enregistre ("starter"), ce qui contredisait la
 * limite affichee.
 */
function planLabel(tenant: Tenant): string {
  if (
    isTrialActive(tenant.subscription_status as SubscriptionStatus | null, tenant.trial_ends_at)
  ) {
    return 'pendant votre essai (offre Business)';
  }
  return `pour votre offre ${tenant.subscription_plan || 'starter'}`;
}

/**
 * Decision G.a du proprietaire (2026-11-28) : le gerant compte comme PERSONNEL
 * (`maxStaff`), pas comme administrateur (`maxAdmins`). C'est la règle d'avant
 * le lot 1. Un seul endroit pour la changer.
 */
export type ManagerSeat = 'staff' | 'admin';
const MANAGER_SEAT = 'staff' as ManagerSeat;

/**
 * Le membre occupe-t-il un siege d'administrateur ? Proprietaire toujours ;
 * gerant si `managerSeat` vaut `admin`.
 */
export function isAdminSeat(
  postes: readonly string[],
  managerSeat: ManagerSeat = MANAGER_SEAT,
): boolean {
  return postes.includes('owner') || (managerSeat === 'admin' && postes.includes('manager'));
}

/**
 * Refus du declencheur de places de la base (`zz_admin_users_plafond_sieges`,
 * migration 20261205190000) : le perdant d'une course entre deux ajouts, ou un
 * chemin qui ne comptait pas les places. 23514 seul ne suffit pas (toute
 * contrainte CHECK le rend) : le texte du declencheur le confirme.
 */
export function isSeatLimitError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  return error?.code === '23514' && (error.message ?? '').startsWith('Seat limit reached');
}

/** Pour la personne invitee : elle ne peut rien changer a la formule. */
export const SEAT_LIMIT_INVITEE_MESSAGE =
  "Ce restaurant n'a plus de place libre dans sa formule. Demandez à votre responsable d'en libérer une, puis réessayez.";

/** Pour la console de la plateforme. */
export const SEAT_LIMIT_PLATFORM_MESSAGE =
  "Ce restaurant n'a plus de place libre dans sa formule. Passez-le à la formule supérieure ou désactivez un membre, puis recommencez.";

/**
 * Order-feature plan gate. Rejects an order that uses a feature the tenant's plan
 * does not include (see src/app/(marketing)/pricing/pricing-data.ts). Called by
 * every order entry point (public storefront route, POS route, POS action) right
 * after the effective plan limits are loaded, so a crafted request cannot use a
 * paid service mode, tips, or a secondary currency the plan does not cover.
 *
 * Throws ServiceError('UNAUTHORIZED') on the first disallowed feature.
 */
export function assertOrderFeaturesAllowed(
  limits: PlanLimits,
  input: {
    service_type?: string | null;
    tip_amount?: number | null;
    display_currency?: string | null;
  },
  defaultCurrency: string,
): void {
  if (input.service_type === 'delivery' && !limits.canAccessDelivery) {
    throw new ServiceError("La livraison n'est pas incluse dans votre offre.", 'UNAUTHORIZED');
  }
  if (input.service_type === 'room_service' && !limits.canAccessRoomService) {
    throw new ServiceError(
      "Le service en chambre n'est pas inclus dans votre offre.",
      'UNAUTHORIZED',
    );
  }
  if ((input.tip_amount ?? 0) > 0 && !limits.canAccessTips) {
    throw new ServiceError('Les pourboires ne sont pas inclus dans votre offre.', 'UNAUTHORIZED');
  }
  if (
    input.display_currency &&
    input.display_currency !== defaultCurrency &&
    !limits.canAccessMultiCurrency
  ) {
    throw new ServiceError("Le multi-devise n'est pas inclus dans votre offre.", 'UNAUTHORIZED');
  }
}

/**
 * Plan Enforcement Service - server-side limit checking.
 *
 * This service ENFORCES plan limits (not just displays them).
 * Every resource creation must check limits before proceeding.
 */
export interface SeatCheckOptions {
  /**
   * A la CREATION d'une invitation: les invitations en attente et non expirees
   * comptent comme des places deja promises. Jamais a l'acceptation (l'invitation
   * acceptee serait comptee contre elle-meme).
   */
  countPendingInvitations?: boolean;
}

export interface PlanEnforcementService {
  canAddAdmin(tenant: Tenant, options?: SeatCheckOptions): Promise<void>;
  canAddStaff(tenant: Tenant, options?: SeatCheckOptions): Promise<void>;
  canAddMenuItem(tenant: Tenant): Promise<void>;
  canAddVenue(tenant: Tenant): Promise<void>;
  canAddMenu(tenant: Tenant): Promise<void>;
  canAddItems(tenant: Tenant, batchSize: number): Promise<void>;
  remainingItemSlots(tenant: Tenant): Promise<number>;
}

export function createPlanEnforcementService(
  supabase: SupabaseClient,
  managerSeat: ManagerSeat = MANAGER_SEAT,
): PlanEnforcementService {
  // Filtre PostgREST des sieges d'administrateur, miroir de `isAdminSeat`.
  const adminSeatFilter =
    managerSeat === 'admin' ? 'postes.cs.{owner},postes.cs.{manager}' : 'postes.cs.{owner}';

  // Places promises: invitations en attente non expirees, meme partage de
  // sieges que les membres actifs (une invitation ne porte jamais `owner`).
  async function pendingInvitations(tenantId: string, seat: 'admin' | 'staff'): Promise<number> {
    const base = supabase
      .from('invitations')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString());
    const { count, error } = await (seat === 'admin'
      ? base.or(adminSeatFilter)
      : managerSeat === 'admin'
        ? base.not('postes', 'cs', '{manager}')
        : base);
    if (error) {
      throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
    }
    return count || 0;
  }

  return {
    /**
     * Check if tenant can add more admin users
     */
    async canAddAdmin(tenant: Tenant, options?: SeatCheckOptions): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxAdmins === -1) return;

      const { count, error } = await supabase
        .from('admin_users')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true)
        .is('deleted_at', null)
        // Seuls les sieges d'administrateur comptent ici: le personnel a son
        // propre quota (canAddStaff). Les compter faisait qu'un caissier
        // embauche prenait le siege d'administrateur d'une formule Starter.
        .or(adminSeatFilter);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      const pending = options?.countPendingInvitations
        ? await pendingInvitations(tenant.id, 'admin')
        : 0;
      if ((count || 0) + pending >= limits.maxAdmins) {
        throw new ServiceError(
          `Limite atteinte : ${limits.maxAdmins} administrateur(s) maximum ${planLabel(tenant)}. Passez au plan supérieur pour en ajouter plus.`,
          'VALIDATION',
        );
      }
    },

    /**
     * Check if tenant can add more staff members: tout membre actif qui
     * n'occupe pas un siège d'administrateur (ni la plateforme).
     */
    async canAddStaff(tenant: Tenant, options?: SeatCheckOptions): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxStaff === -1) return;

      const staffCount = supabase
        .from('admin_users')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true)
        .is('deleted_at', null)
        .not('postes', 'cs', '{owner}')
        .not('is_super_admin', 'is', true);
      const staffQuery =
        managerSeat === 'admin' ? staffCount.not('postes', 'cs', '{manager}') : staffCount;
      const { count, error } = await staffQuery;

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      const pending = options?.countPendingInvitations
        ? await pendingInvitations(tenant.id, 'staff')
        : 0;
      if ((count || 0) + pending >= limits.maxStaff) {
        throw new ServiceError(
          `Limite atteinte : ${limits.maxStaff} membre(s) d'équipe maximum ${planLabel(tenant)}. Passez au plan supérieur pour en ajouter plus.`,
          'VALIDATION',
        );
      }
    },

    /**
     * Check if tenant can add more menu items
     */
    async canAddMenuItem(tenant: Tenant): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxItems === -1) return;

      const { count, error } = await supabase
        .from('menu_items')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .is('deleted_at', null);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      if ((count || 0) >= limits.maxItems) {
        throw new ServiceError(
          `Limite atteinte : ${limits.maxItems} articles maximum ${planLabel(tenant)}. Passez au plan supérieur pour en ajouter plus.`,
          'VALIDATION',
        );
      }
    },

    /**
     * Check if tenant can add more venues
     */
    async canAddVenue(tenant: Tenant): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxVenues === -1) return;

      const { count, error } = await supabase
        .from('venues')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      if ((count || 0) >= limits.maxVenues) {
        throw new ServiceError(
          `Limite atteinte : ${limits.maxVenues} espace(s) maximum ${planLabel(tenant)}. Passez au plan supérieur pour en ajouter plus.`,
          'VALIDATION',
        );
      }
    },

    /**
     * Check if tenant can add more menus (cartes)
     */
    async canAddMenu(tenant: Tenant): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxMenus === -1) return;

      const { count, error } = await supabase
        .from('menus')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .eq('is_active', true);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      if ((count || 0) >= limits.maxMenus) {
        throw new ServiceError(
          `Limite atteinte : ${limits.maxMenus} carte(s) maximum ${planLabel(tenant)}. Passez au plan supérieur pour en ajouter plus.`,
          'VALIDATION',
        );
      }
    },

    /**
     * Check if tenant can add a batch of items (for bulk imports)
     */
    async canAddItems(tenant: Tenant, batchSize: number): Promise<void> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxItems === -1) return;

      const { count, error } = await supabase
        .from('menu_items')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .is('deleted_at', null);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      if ((count || 0) + batchSize > limits.maxItems) {
        const remaining = limits.maxItems - (count || 0);
        throw new ServiceError(
          `Limite atteinte : ${limits.maxItems} articles maximum ${planLabel(tenant)}. Il vous reste ${Math.max(0, remaining)} emplacement(s) disponible(s).`,
          'VALIDATION',
        );
      }
    },

    /**
     * Number of NEW items the plan still allows (Infinity when unlimited).
     * Used by the Excel import, which also updates existing items: updates must
     * not be blocked by a full plan, only new items count against it.
     */
    async remainingItemSlots(tenant: Tenant): Promise<number> {
      const limits = getPlanLimits(
        tenant.subscription_plan,
        tenant.subscription_status,
        tenant.trial_ends_at,
      );

      if (limits.maxItems === -1) return Number.POSITIVE_INFINITY;

      const { count, error } = await supabase
        .from('menu_items')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenant.id)
        .is('deleted_at', null);

      if (error) {
        throw new ServiceError('Erreur de vérification des limites', 'INTERNAL', error);
      }

      return Math.max(0, limits.maxItems - (count || 0));
    },
  };
}
