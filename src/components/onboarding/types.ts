import type { TeamSize } from '@/lib/establishment-types';
import type { ZoneData } from './tables/types';

// --- Exported data interface (used by child components) ------------------------

export interface OnboardingData {
  // Step 1: Establishment
  establishmentType: string;
  teamSize?: TeamSize;
  address: string;
  city: string;
  country: string;
  /** Vrai des que le pays a ete choisi, et non prerempli (brouillons d'avant le 2026-12-24). */
  countryConfirmed?: boolean;
  phone: string;
  tableCount: number;
  language: string;
  currency: string;
  // Step 1: Type-specific fields
  starRating?: number;
  hasRestaurant?: boolean;
  hasTerrace?: boolean;
  hasWifi?: boolean;
  registerCount?: number;
  hasDelivery?: boolean;
  totalCapacity?: number;
  // Step 2: Tables
  tableConfigMode: 'complete' | 'minimum' | 'skip';
  tableZones: ZoneData[];
  // Step 3: Branding
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  description: string;
  // Step 4: Menu
  menuOption: 'manual' | 'import' | 'template' | 'skip';
  menuItems: Array<{ name: string; price: number; category: string; imageUrl?: string }>;
  // Step 5: QR customization
  qrTemplate: 'minimal' | 'carte' | 'chevalet';
  qrStyle: 'classic' | 'branded';
  qrCta: string;
  qrDescription: string;
  // Tenant info
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
}
