import type { TeamSize } from '@/lib/establishment-types';

interface TableZoneData {
  name: string;
  prefix: string;
  tableCount: number;
  defaultCapacity?: number;
}

export interface OnboardingStepData {
  tenantName?: string;
  establishmentType?: string;
  teamSize?: TeamSize;
  address?: string;
  city?: string;
  country?: string;
  phone?: string;
  tableCount?: number;
  tableConfigMode?: 'complete' | 'minimum' | 'skip';
  tableZones?: TableZoneData[];
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  description?: string;
}

export interface MenuItem {
  name: string;
  price?: number;
  category?: string;
  imageUrl?: string;
}

export interface OnboardingCompleteData {
  tenantName?: string;
  establishmentType?: string;
  teamSize?: TeamSize;
  address?: string;
  city?: string;
  country?: string;
  phone?: string;
  tableCount?: number;
  tableConfigMode?: 'complete' | 'minimum' | 'skip';
  tableZones?: TableZoneData[];
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  description?: string;
  currency?: string;
  language?: string;
  tenantSlug?: string;
  menuItems?: MenuItem[];
  // Type-specific details (stored in tenants.establishment_details)
  starRating?: number;
  hasRestaurant?: boolean;
  hasTerrace?: boolean;
  hasWifi?: boolean;
  registerCount?: number;
  hasDelivery?: boolean;
  totalCapacity?: number;
  // QR choice (stored as the tenant's default qr_designs row)
  qrTemplate?: 'minimal' | 'carte' | 'chevalet';
  qrStyle?: 'classic' | 'branded';
  qrCta?: string;
  qrDescription?: string;
}

/**
 * Full draft data stored as JSONB in onboarding_progress.draft.
 * Mirrors the client-side OnboardingData interface so ALL fields are persisted.
 */
export interface OnboardingDraft {
  // Establishment
  establishmentType?: string;
  teamSize?: TeamSize;
  address?: string;
  city?: string;
  country?: string;
  /** Voir OnboardingData.countryConfirmed. */
  countryConfirmed?: boolean;
  phone?: string;
  tableCount?: number;
  language?: string;
  currency?: string;
  // Type-specific
  starRating?: number;
  hasRestaurant?: boolean;
  hasTerrace?: boolean;
  hasWifi?: boolean;
  registerCount?: number;
  hasDelivery?: boolean;
  totalCapacity?: number;
  // Tables
  tableConfigMode?: string;
  tableZones?: TableZoneData[];
  // Branding
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  description?: string;
  // Menu
  menuOption?: string;
  menuItems?: MenuItem[];
  // QR
  qrTemplate?: string;
  qrStyle?: string;
  qrCta?: string;
  qrDescription?: string;
  // Tenant name (editable during onboarding)
  tenantName?: string;
}

export interface OnboardingState {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  step: number;
  completed: boolean;
  /** Etablissement gele a la naissance (essai deja consomme): abonnement requis. */
  needsSubscription: boolean;
  data: OnboardingDraft;
}

export interface SaveStepResult {
  /** Fields refused by validation: not saved, the rest of the step was. */
  rejectedFields: 'logoUrl'[];
}

export interface OnboardingService {
  saveStep(
    tenantId: string,
    step: number,
    data: OnboardingStepData,
    fullDraft?: OnboardingDraft,
  ): Promise<SaveStepResult>;
  completeOnboarding(tenantId: string, data: OnboardingCompleteData): Promise<{ slug?: string }>;
  getState(tenantId: string): Promise<OnboardingState>;
}
