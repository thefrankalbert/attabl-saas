/**
 * Feature Gating - Centralized plan limits & access control
 *
 * This is the SINGLE SOURCE OF TRUTH for what each plan can do.
 * Used by both server-side checks and client-side SubscriptionContext.
 */

import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';

// --- Plan Limits Definition ---

export interface PlanLimits {
  // Quantitative limits
  maxVenues: number;
  maxAdmins: number;
  maxStaff: number;
  maxMenus: number;
  maxItems: number;
  maxCategories: number;
  // Feature flags
  canAccessPOS: boolean;
  canAccessKDS: boolean;
  canAccessTables: boolean;
  canAccessService: boolean;
  canAccessInventory: boolean;
  canAccessRecipes: boolean;
  canAccessMultiCurrency: boolean;
  canAccessReports: boolean;
  canAccessQrCustomization: boolean;
  canAccessTips: boolean;
  canAccessRoomService: boolean;
  canAccessDelivery: boolean;
  canAccessAIAnalytics: boolean;
  /** Rapports par espace (terrasse, bar...) d'un meme restaurant. Business et plus. */
  canAccessVenueReports: boolean;
  /** Rapports avances: marge par plat, heures fortes, comparaison, paiements, pertes. Business et plus. */
  canAccessAdvancedReports: boolean;
}

export type FeatureKey = keyof PlanLimits;

const PLAN_LIMITS: Record<SubscriptionPlan, PlanLimits> = {
  starter: {
    maxVenues: 1,
    maxAdmins: 1,
    maxStaff: 5,
    maxMenus: -1,
    maxItems: -1,
    maxCategories: -1,
    canAccessPOS: true,
    canAccessKDS: false,
    canAccessTables: false,
    canAccessService: false,
    canAccessInventory: false,
    canAccessRecipes: false,
    canAccessMultiCurrency: false,
    canAccessReports: false,
    canAccessQrCustomization: false,
    canAccessTips: false,
    canAccessRoomService: false,
    canAccessDelivery: false,
    canAccessAIAnalytics: false,
    canAccessVenueReports: false,
    canAccessAdvancedReports: false,
  },
  pro: {
    maxVenues: 2,
    maxAdmins: 2,
    maxStaff: 15,
    maxMenus: -1,
    maxItems: -1,
    maxCategories: -1,
    canAccessPOS: true,
    canAccessKDS: true,
    canAccessTables: true,
    canAccessService: true,
    canAccessInventory: true,
    canAccessRecipes: true,
    canAccessMultiCurrency: true,
    canAccessReports: true,
    canAccessQrCustomization: true,
    canAccessTips: true,
    canAccessRoomService: false,
    canAccessDelivery: false,
    canAccessAIAnalytics: false,
    canAccessVenueReports: false,
    canAccessAdvancedReports: false,
  },
  business: {
    maxVenues: 10,
    maxAdmins: -1,
    maxStaff: -1,
    maxMenus: -1,
    maxItems: -1,
    maxCategories: -1,
    canAccessPOS: true,
    canAccessKDS: true,
    canAccessTables: true,
    canAccessService: true,
    canAccessInventory: true,
    canAccessRecipes: true,
    canAccessMultiCurrency: true,
    canAccessReports: true,
    canAccessQrCustomization: true,
    canAccessTips: true,
    canAccessRoomService: true,
    canAccessDelivery: true,
    canAccessAIAnalytics: true,
    canAccessVenueReports: true,
    canAccessAdvancedReports: true,
  },
  enterprise: {
    maxVenues: -1,
    maxAdmins: -1,
    maxStaff: -1,
    maxMenus: -1,
    maxItems: -1,
    maxCategories: -1,
    canAccessPOS: true,
    canAccessKDS: true,
    canAccessTables: true,
    canAccessService: true,
    canAccessInventory: true,
    canAccessRecipes: true,
    canAccessMultiCurrency: true,
    canAccessReports: true,
    canAccessQrCustomization: true,
    canAccessTips: true,
    canAccessRoomService: true,
    canAccessDelivery: true,
    canAccessAIAnalytics: true,
    canAccessVenueReports: true,
    canAccessAdvancedReports: true,
  },
};

// --- Human-readable plan names ---

export const PLAN_NAMES: Record<SubscriptionPlan, string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
  enterprise: 'Enterprise',
};

// --- Helper Functions ---

/**
 * Check if a trial period is still active
 */
export function isTrialActive(
  status?: SubscriptionStatus | null,
  trialEndsAt?: string | null,
): boolean {
  if (status !== 'trial') return false;
  if (!trialEndsAt) return false;
  return new Date(trialEndsAt) > new Date();
}

/**
 * Get the effective plan.
 *
 * Pendant l'essai de 14 jours, le restaurant a TOUTES les fonctionnalites
 * (offre Business), decision du proprietaire du 2026-11-20: il teste tout, puis
 * il s'abonne ou il s'arrete. Copie SQL: public.tenant_effective_plan
 * (migration 20261121100000), gardee par le test pgTAP
 * plan_effectif_essai_business.test.sql.
 */
export function getEffectivePlan(
  plan?: SubscriptionPlan | null,
  status?: SubscriptionStatus | null,
  trialEndsAt?: string | null,
): SubscriptionPlan {
  if (isTrialActive(status, trialEndsAt)) {
    return 'business';
  }

  // Essai expire (statut encore 'trial' en attendant le gel de la nuit): il ne
  // garde pas le plan choisi a l'inscription. Sans abonnement, rien de payant.
  if (status === 'trial') {
    return 'starter';
  }

  // F3 + audit: l'entitlement DERIVE du statut, il ne le duplique pas.
  //
  // Cette fonction ne regardait pas le statut du tout. Un tenant 'cancelled',
  // 'frozen', 'pending' ou 'paused' gardait donc toutes les fonctionnalites de
  // son plan, alors que isSubscriptionUsable le declarait inutilisable partout
  // ailleurs (middleware, garde de commande). Le gel ne gelait rien, et qui
  // resiliait gardait son plan a vie.
  //
  // Enumerer les statuts fautifs ici recreerait la meme derive au prochain
  // statut ajoute. Une seule source: si l'abonnement n'est pas utilisable, le
  // plan effectif est 'starter'. 'past_due' reste utilisable et garde son plan -
  // la relance Stripe est en cours, et le cron de gel le borne dans le temps.
  if (!isSubscriptionUsable(status)) {
    return 'starter';
  }

  // Fallback to 'starter' if plan is missing or not recognized
  return plan && plan in PLAN_LIMITS ? plan : 'starter';
}

/**
 * Get plan limits for a tenant (considering trial status)
 */
export function getPlanLimits(
  plan?: SubscriptionPlan | null,
  status?: SubscriptionStatus | null,
  trialEndsAt?: string | null,
): PlanLimits {
  const effectivePlan = getEffectivePlan(plan, status, trialEndsAt);
  return PLAN_LIMITS[effectivePlan];
}

/**
 * Check if a specific boolean feature is accessible
 */
export function canAccessFeature(
  feature: keyof Pick<
    PlanLimits,
    | 'canAccessPOS'
    | 'canAccessKDS'
    | 'canAccessTables'
    | 'canAccessService'
    | 'canAccessInventory'
    | 'canAccessRecipes'
    | 'canAccessMultiCurrency'
    | 'canAccessReports'
    | 'canAccessQrCustomization'
    | 'canAccessTips'
    | 'canAccessRoomService'
    | 'canAccessDelivery'
    | 'canAccessAIAnalytics'
    | 'canAccessVenueReports'
    | 'canAccessAdvancedReports'
  >,
  plan?: SubscriptionPlan | null,
  status?: SubscriptionStatus | null,
  trialEndsAt?: string | null,
): boolean {
  const limits = getPlanLimits(plan, status, trialEndsAt);
  return limits[feature] as boolean;
}

/**
 * Calculate days remaining in trial
 */
export function getTrialDaysRemaining(
  trialEndsAt?: string | null,
  nowMs: number = Date.now(),
): number {
  if (!trialEndsAt) return 0;
  const diff = new Date(trialEndsAt).getTime() - nowMs;
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

/**
 * Check if subscription is in a valid/usable state
 */
export function isSubscriptionUsable(status?: SubscriptionStatus | null): boolean {
  if (!status) return false;
  return ['trial', 'active', 'past_due'].includes(status);
}
