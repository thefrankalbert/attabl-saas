// Types tenant & utilisateurs admin pour l'administration multi-tenant ATTABL SaaS

import type { SubscriptionPlan, SubscriptionStatus, BillingInterval } from '@/types/billing';
import type { PermissionMap, Poste } from '@/types/permission.types';
import type { CurrencyCode } from './enums.types';

// --- Types principaux (avec tenant_id) ---------------------

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  logo_url?: string;
  primary_color?: string;
  secondary_color?: string;
  font_family?: string;
  is_active: boolean;
  created_at: string;
  // --- Subscription fields ------------------------------
  subscription_plan?: SubscriptionPlan;
  subscription_status?: SubscriptionStatus;
  trial_ends_at?: string;
  /**
   * Suspension decidee par le super-admin de la plateforme. CTR7-1: elle est
   * desormais APPLIQUEE (proxy admin, prise de commande), pas seulement
   * affichee - le webhook Stripe reecrit `is_active` a chaque evenement.
   * Volontairement absente de `toPublicTenant`: le convive n'a rien a en savoir.
   */
  suspended_at?: string | null;
  /**
   * Cause d'un gel (`subscription_status = 'frozen'`). Lue en service_role par le
   * cache tenant: decide si la carte reste visible apres la fin de l'essai
   * (`storefrontAccess`). Absente de `toPublicTenant`.
   */
  freeze_reason?: string | null;
  stripe_customer_id?: string;
  stripe_subscription_id?: string;
  billing_interval?: BillingInterval;
  // --- Business config ----------------------------------
  currency?: CurrencyCode;
  supported_currencies?: CurrencyCode[];
  tax_rate?: number;
  service_charge_rate?: number;
  enable_tax?: boolean;
  enable_service_charge?: boolean;
  enable_coupons?: boolean;
  // --- Establishment -----------------------------------
  establishment_type?: string;
  city?: string;
  country?: string;
  table_count?: number;
  onboarding_completed?: boolean;
  // --- Extras --------------------------------------------
  description?: string;
  address?: string;
  phone?: string;
  notification_sound_id?: string;
  idle_timeout_minutes?: number | null;
  screen_lock_mode?: 'overlay' | 'password';
  bar_display_enabled?: boolean;
  // --- Opening hours -------------------------------------
  opening_hours?: OpeningHoursMap | null;
  // --- Custom domain -------------------------------------
  custom_domain?: string | null;
  // --- Payment methods -----------------------------------
  enabled_payment_methods?: string[];
  category_illustrations?: boolean;
  // --- Behavioral tracking -------------------------------
  activation_events?: Record<string, string>;
  last_active_at?: string | null;
}

export type OpeningHoursDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type OpeningHoursMap = Partial<Record<OpeningHoursDay, { open: string; close: string }>>;

export interface AdminUser {
  id: string;
  user_id: string;
  tenant_id: string;
  email: string;
  full_name?: string;
  phone?: string;
  /** Postes cumules, ordre canonique. La verite des droits (jamais `role`). */
  postes: Poste[];
  is_active: boolean;
  last_login?: string;
  last_login_at?: string;
  login_count?: number;
  created_at: string;
  created_by?: string;
  /** Reglage par personne : il tranche avant les postes, dans les deux sens. */
  permission_overrides?: PermissionMap | null;
}

/**
 * Ce que le plan de salle lit d'un membre proposable a une table : ni email,
 * ni telephone, ni reglage par personne (ils ne quittent pas le serveur).
 */
export type FloorServer = Pick<
  AdminUser,
  'id' | 'tenant_id' | 'user_id' | 'full_name' | 'postes' | 'is_active'
>;
