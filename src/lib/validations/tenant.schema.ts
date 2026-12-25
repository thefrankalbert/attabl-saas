import { z } from 'zod';
import { establishmentDetailsSchema } from './establishment-details.schema';
import { phoneSchema } from './common.schema';
import { teamSizeSchema } from './establishment.schema';
import { expandShortHex } from '@/lib/utils/hex-color';
import { renderableImageUrlSchema } from './image-url.schema';
import { findSettingsCountry } from '@/lib/validations/platform-client.schema';

/**
 * Zod schemas for tenant validation.
 * Used in tenant-settings server action.
 */

const hexColorRegex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const daySlotSchema = z
  .object({
    open: z.string().regex(hhmmRegex, 'Heure invalide (format HH:mm)'),
    close: z.string().regex(hhmmRegex, 'Heure invalide (format HH:mm)'),
  })
  .refine((slot) => slot.open < slot.close, {
    message: "L'heure de fermeture doit être après l'ouverture",
  });

/**
 * Weekly opening hours: a partial per-weekday map of { open, close } in "HH:mm".
 * A day absent from the map means closed that day. An empty map means "no hours
 * configured / always open" (see computeOpeningState in src/lib/opening-hours.ts).
 * Overnight ranges are not supported (the reader compares within a single day),
 * so close must be after open. .strict() rejects unknown weekday keys.
 */
export const openingHoursSchema = z
  .object({
    mon: daySlotSchema.optional(),
    tue: daySlotSchema.optional(),
    wed: daySlotSchema.optional(),
    thu: daySlotSchema.optional(),
    fri: daySlotSchema.optional(),
    sat: daySlotSchema.optional(),
    sun: daySlotSchema.optional(),
  })
  .strict();

export const updateTenantSettingsSchema = z.object({
  // name + colors are optional at the schema level so a partial save (the
  // custom-domain quick-save) can omit them; the main settings form still
  // requires them client-side, and they are validated here when present.
  name: z
    .string()
    .min(2, 'Le nom doit contenir au moins 2 caractères')
    .max(100, 'Le nom ne doit pas dépasser 100 caractères')
    .optional(),
  description: z.string().max(500, 'La description ne doit pas dépasser 500 caractères').optional(),
  primaryColor: z
    .string()
    .regex(hexColorRegex, 'Couleur primaire invalide (format: #RGB ou #RRGGBB)')
    // B27: enregistree en #RRGGBB, seul format que lit la vitrine.
    .transform(expandShortHex)
    .optional(),
  secondaryColor: z
    .string()
    .regex(hexColorRegex, 'Couleur secondaire invalide (format: #RGB ou #RRGGBB)')
    .transform(expandShortHex)
    .optional(),
  address: z.string().max(200, "L'adresse ne doit pas dépasser 200 caractères").optional(),
  city: z.string().max(100, 'La ville ne doit pas dépasser 100 caractères').optional(),
  // Le pays fixe le fuseau et les moyens de paiement : un nom inconnu les
  // faussait en silence. Vide = inchange, jamais efface.
  country: z
    .string()
    .max(100, 'Le pays ne doit pas dépasser 100 caractères')
    .refine((v) => v.trim() === '' || findSettingsCountry(v) !== undefined, {
      message: "Ce pays n'est pas reconnu : choisissez-le dans la liste",
    })
    .transform(findSettingsCountry)
    .optional(),
  phone: phoneSchema.optional(),
  // Audit securite du 2026-12-13 (L4-B4): seulement une image de notre
  // stockage, comme a l'onboarding. Une adresse tierce ferait partir l'IP des
  // invites et des convives chez un tiers. La chaine vide retire le logo.
  logoUrl: z.union([z.literal(''), renderableImageUrlSchema]).optional(),
  notificationSoundId: z.string().max(500).optional(),
  establishmentType: z.string().max(50).optional(),
  teamSize: teamSizeSchema.optional(),
  tableCount: z.number().int().min(0).max(500).optional(),
  // Details propres au type (etoiles, terrasse, wifi...), saisis a l'onboarding
  establishmentDetails: establishmentDetailsSchema.optional(),
  // --- Production upgrade: business config -----------------
  currency: z.enum(['XAF', 'XOF', 'EUR', 'USD']).optional(),
  supportedCurrencies: z
    .array(z.enum(['XAF', 'XOF', 'EUR', 'USD']))
    .min(1)
    .optional(),
  taxRate: z
    .number()
    .min(0, 'Le taux ne peut pas être négatif')
    .max(100, 'Le taux ne peut pas dépasser 100 %')
    .optional(),
  serviceChargeRate: z
    .number()
    .min(0, 'Le taux ne peut pas être négatif')
    .max(100, 'Le taux ne peut pas dépasser 100 %')
    .optional(),
  enableTax: z.boolean().optional(),
  enableServiceCharge: z.boolean().optional(),
  enableCoupons: z.boolean().optional(),
  // --- KDS / Kitchen display ----------------------------
  barDisplayEnabled: z.boolean().optional(),
  // --- Journee de service (lot 2 des roles, decision 7) ---
  // Heure locale a laquelle commence la journee de service : 0 a 23, comme la
  // contrainte `tenants_service_day_start_hour_check`.
  serviceDayStartHour: z
    .number()
    .int("L'heure doit être un nombre entier")
    .min(0, "L'heure doit être comprise entre 0 et 23")
    .max(23, "L'heure doit être comprise entre 0 et 23")
    .optional(),
  // --- Idle timeout / screen lock ------------------------
  idleTimeoutMinutes: z
    .number()
    .int()
    .min(5, 'Minimum 5 minutes')
    .max(120, 'Maximum 120 minutes')
    .nullable()
    .optional(),
  screenLockMode: z.enum(['overlay', 'password']).optional(),
  qrOrdersRequireValidation: z.boolean().optional(),
  takeawayOrdersDirectToKitchen: z.boolean().optional(),
  categoryIllustrations: z.boolean().optional(),
  // --- Opening hours ---------------------------------------
  openingHours: openingHoursSchema.optional(),
});
