import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from './errors';
import type { CurrencyCode, OpeningHoursMap } from '@/types/admin.types';
import type { EstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import { resolveTenantTimezone } from '@/lib/timezones';
import type { TeamSize } from '@/lib/establishment-types';

interface TenantSettings {
  name?: string;
  description?: string;
  primaryColor?: string;
  secondaryColor?: string;
  address?: string;
  city?: string;
  country?: string;
  phone?: string;
  logoUrl?: string;
  notificationSoundId?: string;
  // Establishment
  establishmentType?: string;
  teamSize?: TeamSize;
  tableCount?: number;
  establishmentDetails?: EstablishmentDetails;
  // Facturation fields
  currency?: CurrencyCode;
  qrOrdersRequireValidation?: boolean;
  takeawayOrdersDirectToKitchen?: boolean;
  categoryIllustrations?: boolean;
  supportedCurrencies?: CurrencyCode[];
  enableTax?: boolean;
  taxRate?: number;
  enableServiceCharge?: boolean;
  serviceChargeRate?: number;
  enableCoupons?: boolean;
  // KDS
  barDisplayEnabled?: boolean;
  /** Heure locale (0 a 23) ou commence la journee de service. */
  serviceDayStartHour?: number;
  // Idle timeout
  idleTimeoutMinutes?: number | null;
  screenLockMode?: 'overlay' | 'password';
  // Opening hours
  openingHours?: OpeningHoursMap;
  // Custom domain: NOT here on purpose. Only the platform sets it
  // (platform-admin.service setCustomDomain, audit C-083).
}

/**
 * Tenant service - handles tenant lookup and settings updates.
 *
 * Extracted from tenant-settings.ts server action and orders route.
 */
export interface TenantService {
  updateSettings(tenantId: string, settings: TenantSettings): Promise<void>;
}

export function createTenantService(supabase: SupabaseClient): TenantService {
  return {
    /**
     * Updates tenant settings.
     * Maps camelCase input to snake_case database columns.
     */
    async updateSettings(tenantId: string, settings: TenantSettings): Promise<void> {
      // Validate hex color format (3- or 6-digit, matching the Zod schema).
      const hexColorRegex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
      if (settings.primaryColor && !hexColorRegex.test(settings.primaryColor)) {
        throw new ServiceError('Format de couleur invalide', 'VALIDATION');
      }
      if (settings.secondaryColor && !hexColorRegex.test(settings.secondaryColor)) {
        throw new ServiceError('Format de couleur invalide', 'VALIDATION');
      }

      // Partial PATCH: only columns whose value was actually provided are
      // written. A field left `undefined` (absent from the submitted form) is
      // NOT touched, so a partial save - e.g. the custom-domain quick-save that
      // only sends the domain - can never reset unrelated settings (name,
      // colors, currency, taxes, KDS...) to their defaults.
      const update: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
        ...(settings.name !== undefined && { name: settings.name }),
        ...(settings.primaryColor !== undefined && { primary_color: settings.primaryColor }),
        ...(settings.secondaryColor !== undefined && { secondary_color: settings.secondaryColor }),
        ...(settings.description !== undefined && { description: settings.description || null }),
        ...(settings.address !== undefined && { address: settings.address || null }),
        ...(settings.city !== undefined && { city: settings.city || null }),
        // Le fuseau suit le pays dans la MEME ecriture (lot 2 des roles, V2) : la
        // base en deduit la journee de service des postes de caisse.
        ...(settings.country !== undefined && {
          country: settings.country || null,
          timezone: resolveTenantTimezone({ country: settings.country }),
        }),
        ...(settings.phone !== undefined && { phone: settings.phone || null }),
        ...(settings.logoUrl !== undefined && { logo_url: settings.logoUrl || null }),
        ...(settings.establishmentType !== undefined && {
          establishment_type: settings.establishmentType || null,
        }),
        ...(settings.teamSize !== undefined && { taille_equipe: settings.teamSize }),
        ...(settings.tableCount !== undefined && { table_count: settings.tableCount }),
        ...(settings.establishmentDetails !== undefined && {
          establishment_details: settings.establishmentDetails,
        }),
        ...(settings.notificationSoundId !== undefined && {
          notification_sound_id: settings.notificationSoundId || null,
        }),
        // Facturation fields
        ...(settings.currency !== undefined && { currency: settings.currency }),
        ...(settings.supportedCurrencies !== undefined && {
          supported_currencies: settings.supportedCurrencies,
        }),
        ...(settings.enableTax !== undefined && { enable_tax: settings.enableTax }),
        ...(settings.taxRate !== undefined && { tax_rate: settings.taxRate }),
        ...(settings.enableServiceCharge !== undefined && {
          enable_service_charge: settings.enableServiceCharge,
        }),
        ...(settings.serviceChargeRate !== undefined && {
          service_charge_rate: settings.serviceChargeRate,
        }),
        ...(settings.enableCoupons !== undefined && { enable_coupons: settings.enableCoupons }),
        // KDS
        ...(settings.barDisplayEnabled !== undefined && {
          bar_display_enabled: settings.barDisplayEnabled,
        }),
        ...(settings.serviceDayStartHour !== undefined && {
          service_day_start_hour: settings.serviceDayStartHour,
        }),
        // Idle timeout (null is a real value = disabled, only undefined is skipped)
        ...(settings.idleTimeoutMinutes !== undefined && {
          idle_timeout_minutes: settings.idleTimeoutMinutes,
        }),
        ...(settings.screenLockMode !== undefined && { screen_lock_mode: settings.screenLockMode }),
        // D5 : commandes QR retenues jusqu'a la validation d'un serveur
        ...(settings.qrOrdersRequireValidation !== undefined && {
          qr_orders_require_validation: settings.qrOrdersRequireValidation,
        }),
        // S2 : commandes sans table envoyees directement en cuisine
        ...(settings.categoryIllustrations !== undefined && {
          category_illustrations: settings.categoryIllustrations,
        }),
        ...(settings.takeawayOrdersDirectToKitchen !== undefined && {
          takeaway_orders_direct_to_kitchen: settings.takeawayOrdersDirectToKitchen,
        }),
        // Opening hours
        ...(settings.openingHours !== undefined && { opening_hours: settings.openingHours }),
      };

      const { error, count } = await supabase
        .from('tenants')
        .update(update, { count: 'exact' })
        .eq('id', tenantId);

      if (error) {
        // D7 (audit 2026-12-03) : la base fige la devise des la premiere
        // commande (trg_tenants_devise_figee). Changer de devise rendrait
        // l'historique, stocke en unites mineures, faux d'un facteur 100.
        if ((error as { hint?: string }).hint === 'tenants_devise_figee') {
          throw new ServiceError(
            'La devise ne peut plus changer : votre restaurant a déjà des commandes. Contactez le support si elle est fausse.',
            'VALIDATION',
            error,
          );
        }
        // 42501 : refus de droit de la base (dont la garde de la journee de
        // service, `trg_tenants_journee_de_service`), pas une panne.
        if (error.code === '42501') {
          throw new ServiceError(
            'Votre rôle ne permet pas de modifier ces paramètres du restaurant',
            'UNAUTHORIZED',
            error,
          );
        }
        throw new ServiceError('Erreur lors de la mise à jour des paramètres', 'INTERNAL', error);
      }
      // Un UPDATE refuse par la RLS ne leve aucune erreur: il ne touche aucune
      // ligne. Sans ce controle, l'ecran affichait "enregistre" alors que rien
      // n'avait change (revue L100, B103).
      if (count === 0) {
        throw new ServiceError(
          'Votre rôle ne permet pas de modifier les paramètres du restaurant',
          'UNAUTHORIZED',
        );
      }
    },
  };
}
