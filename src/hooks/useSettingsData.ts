'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useToast } from '@/components/ui/use-toast';
import { actionUpdateTenantSettings } from '@/app/actions/tenant-settings';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import { openingHoursSchema } from '@/lib/validations/tenant.schema';
import { findSettingsCountry } from '@/lib/validations/platform-client.schema';
import { teamSizeSchema } from '@/lib/validations/establishment.schema';
import type { TeamSize } from '@/lib/establishment-types';
import {
  establishmentDetailsSchema,
  type EstablishmentDetails,
} from '@/lib/validations/establishment-details.schema';
import type { CurrencyCode, OpeningHoursMap } from '@/types/admin.types';
import type { UseFormReturn, FieldErrors } from 'react-hook-form';

// --- Schema ------------------------------------------------

function createSettingsSchema(messages: { nameMinLength: string; invalidColor: string }) {
  return z.object({
    name: z.string().min(2, messages.nameMinLength),
    description: z.string().optional(),
    primaryColor: z.string().regex(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/, messages.invalidColor),
    secondaryColor: z.string().regex(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/, messages.invalidColor),
    address: z.string().optional(),
    city: z.string().optional(),
    country: z.string().optional(),
    phone: z.string().optional(),
    logo_url: z.string().optional(),
    // Establishment
    establishmentType: z.string().optional(),
    teamSize: teamSizeSchema.optional(),
    tableCount: z.number().int().min(0).max(500).optional(),
    establishmentDetails: establishmentDetailsSchema.optional(),
    // Billing fields
    currency: z.enum(['XAF', 'XOF', 'EUR', 'USD']).optional(),
    supportedCurrencies: z
      .array(z.enum(['XAF', 'XOF', 'EUR', 'USD']))
      .min(1)
      .optional(),
    enableTax: z.boolean().optional(),
    taxRate: z.number().min(0).max(100).optional(),
    enableServiceCharge: z.boolean().optional(),
    serviceChargeRate: z.number().min(0).max(100).optional(),
    enableCoupons: z.boolean().optional(),
    // KDS
    barDisplayEnabled: z.boolean().optional(),
    // Journee de service (heure locale, 0 a 23)
    serviceDayStartHour: z.number().int().min(0).max(23).optional(),
    // Idle timeout
    idleTimeoutMinutes: z.number().int().min(5).max(120).nullable().optional(),
    screenLockMode: z.enum(['overlay', 'password']).optional(),
    // D5: commandes QR retenues jusqu'a la validation d'un serveur
    qrOrdersRequireValidation: z.boolean().optional(),
    // S2: commandes sans table envoyees directement en cuisine
    takeawayOrdersDirectToKitchen: z.boolean().optional(),
    categoryIllustrations: z.boolean().optional(),
    // Opening hours
    openingHours: openingHoursSchema.optional(),
  });
}

export type SettingsFormValues = z.infer<ReturnType<typeof createSettingsSchema>>;

// --- Types -------------------------------------------------

export interface SettingsTenant {
  id: string;
  slug: string;
  name: string;
  description?: string;
  logo_url?: string;
  primary_color?: string;
  secondary_color?: string;
  address?: string;
  city?: string;
  country?: string;
  phone?: string;
  establishment_type?: string;
  taille_equipe?: TeamSize | null;
  table_count?: number;
  establishment_details?: EstablishmentDetails;
  notification_sound_id?: string;
  currency?: CurrencyCode;
  supported_currencies?: CurrencyCode[];
  enable_tax?: boolean;
  tax_rate?: number;
  enable_service_charge?: boolean;
  service_charge_rate?: number;
  enable_coupons?: boolean;
  bar_display_enabled?: boolean;
  service_day_start_hour?: number;
  idle_timeout_minutes?: number | null;
  screen_lock_mode?: 'overlay' | 'password';
  qr_orders_require_validation?: boolean;
  takeaway_orders_direct_to_kitchen?: boolean;
  category_illustrations?: boolean;
  /** D7: la devise est figee des la premiere commande (garde en base). */
  has_orders?: boolean;
  opening_hours?: OpeningHoursMap | null;
  custom_domain?: string | null;
}

export interface UseSettingsDataReturn {
  form: UseFormReturn<SettingsFormValues>;
  logoPreview: string | null;
  saving: boolean;
  selectedSoundId: string;
  setSelectedSoundId: (id: string) => void;
  hasUnsavedChanges: boolean;
  handleLogoChange: (url: string) => void;
  handleLogoRemove: () => void;
  onSubmit: (data: SettingsFormValues) => Promise<void>;
  onValidationError: (errors: FieldErrors<SettingsFormValues>) => void;
}

// --- Hook --------------------------------------------------

export function useSettingsData(tenant: SettingsTenant): UseSettingsDataReturn {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const { toast } = useToast();

  const settingsSchema = createSettingsSchema({
    nameMinLength: t('nameMinLength'),
    invalidColor: t('invalidColor'),
  });

  const [logoPreview, setLogoPreview] = useState<string | null>(tenant.logo_url || null);
  const [saving, setSaving] = useState(false);
  // Last SAVED sound: the baseline that says whether the sound choice is unsaved.
  const [savedSoundId, setSavedSoundId] = useState(tenant.notification_sound_id || 'classic-bell');
  const [selectedSoundId, setSelectedSoundId] = useState(savedSoundId);

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: tenant.name,
      description: tenant.description || '',
      primaryColor: tenant.primary_color || '#000000',
      secondaryColor: tenant.secondary_color || '#FFFFFF',
      address: tenant.address || '',
      city: tenant.city || '',
      country: tenant.country || '',
      phone: tenant.phone || '',
      logo_url: tenant.logo_url || '',
      establishmentType: tenant.establishment_type || 'restaurant',
      teamSize: tenant.taille_equipe ?? undefined,
      tableCount: tenant.table_count ?? 10,
      establishmentDetails: tenant.establishment_details ?? {},
      currency: tenant.currency || 'XAF',
      // The base currency is always accepted: add it if a stored list predates it,
      // so the next save writes a consistent list.
      supportedCurrencies: Array.from(
        new Set<CurrencyCode>([tenant.currency || 'XAF', ...(tenant.supported_currencies ?? [])]),
      ),
      enableTax: tenant.enable_tax ?? false,
      taxRate: tenant.tax_rate ?? 0,
      enableServiceCharge: tenant.enable_service_charge ?? false,
      serviceChargeRate: tenant.service_charge_rate ?? 0,
      enableCoupons: tenant.enable_coupons ?? false,
      barDisplayEnabled: tenant.bar_display_enabled ?? false,
      serviceDayStartHour: tenant.service_day_start_hour ?? 6,
      // null = idle lock disabled; preserve it instead of silently re-enabling
      idleTimeoutMinutes: tenant.idle_timeout_minutes ?? null,
      screenLockMode: tenant.screen_lock_mode ?? 'overlay',
      qrOrdersRequireValidation: tenant.qr_orders_require_validation ?? false,
      takeawayOrdersDirectToKitchen: tenant.takeaway_orders_direct_to_kitchen ?? false,
      categoryIllustrations: tenant.category_illustrations ?? true,
      openingHours: tenant.opening_hours ?? {},
    },
  });

  // ponytail: le logo passe par ImageUpload (recadrage + /api/upload, 10 Mo).
  // L'ancien gestionnaire de fichier (limite 2 Mo) n'etait branche nulle part:
  // il est retire avec son etat `uploading` (audit C-079).
  // Called by ImageUpload after crop+upload is done
  const handleLogoChange = (url: string) => {
    setLogoPreview(url);
    form.setValue('logo_url', url);
    toast({ title: t('logoUploaded') });
  };

  const handleLogoRemove = () => {
    setLogoPreview(null);
    form.setValue('logo_url', '');
  };

  const onValidationError = (errors: FieldErrors<SettingsFormValues>) => {
    // Les erreurs imbriquees (horaires, details) n'ont pas de `message` au premier niveau:
    // on descend jusqu'au premier message reel (audit C-075).
    const findMessage = (node: unknown): string | undefined => {
      if (!node || typeof node !== 'object') return undefined;
      const record = node as Record<string, unknown>;
      if (typeof record.message === 'string' && record.message) return record.message;
      for (const [key, value] of Object.entries(record)) {
        if (key === 'ref') continue;
        const found = findMessage(value);
        if (found) return found;
      }
      return undefined;
    };
    const message = findMessage(errors) ?? t('validationError');
    toast({
      title: t('validationErrorTitle'),
      description: message,
      variant: 'destructive',
    });
  };

  const onSubmit = async (data: SettingsFormValues) => {
    setSaving(true);
    try {
      // Prepare form data for server action
      const formData = new FormData();
      formData.append('name', data.name);
      formData.append('description', data.description || '');
      formData.append('primaryColor', data.primaryColor);
      formData.append('secondaryColor', data.secondaryColor);
      formData.append('address', data.address || '');
      formData.append('city', data.city || '');
      formData.append('phone', data.phone || '');
      // Sent only when it changed since the last save (an empty value clears
      // the logo); the service skips fields absent from the FormData. Since
      // the audit of 2026-12-13 (L4-B4) the server only accepts a logo from our
      // own storage: an older stored address must not block every other
      // setting, so an untouched logo is not re-validated.
      const logoInitial = form.formState.defaultValues?.logo_url ?? '';
      if ((data.logo_url ?? '') !== logoInitial) {
        formData.append('logoUrl', data.logo_url ?? '');
      }
      // A recognised country is always sent, changed or not: the server derives
      // the timezone from it, which repairs one stored before the name was known.
      // A name the app does not recognise is refused there and must not block
      // the other settings.
      if (data.country && findSettingsCountry(data.country)) {
        formData.append('country', data.country);
      }
      formData.append('notificationSoundId', selectedSoundId);
      formData.append('establishmentType', data.establishmentType || 'restaurant');
      if (data.teamSize) formData.append('teamSize', data.teamSize);
      // tableCount is only editable here for a hotel (the number of rooms); for
      // other types it is not sent - the partial-PATCH action leaves the stored
      // value untouched.
      if (data.establishmentType === 'hotel' && data.tableCount != null) {
        formData.append('tableCount', String(data.tableCount));
      }
      formData.append('establishmentDetails', JSON.stringify(data.establishmentDetails ?? {}));
      // Billing fields - reset rates to 0 when toggle is off to avoid stale invalid values
      formData.append('currency', data.currency || 'XAF');
      if (data.supportedCurrencies) {
        formData.append('supportedCurrencies', JSON.stringify(data.supportedCurrencies));
      }
      formData.append('enableTax', data.enableTax ? 'true' : 'false');
      formData.append('taxRate', String(data.enableTax ? (data.taxRate ?? 0) : 0));
      formData.append('enableServiceCharge', data.enableServiceCharge ? 'true' : 'false');
      formData.append(
        'serviceChargeRate',
        String(data.enableServiceCharge ? (data.serviceChargeRate ?? 0) : 0),
      );
      formData.append('enableCoupons', data.enableCoupons ? 'true' : 'false');
      // KDS
      formData.append('barDisplayEnabled', data.barDisplayEnabled ? 'true' : 'false');
      formData.append('serviceDayStartHour', String(data.serviceDayStartHour ?? 6));
      // Idle timeout - empty string means "disabled" (null); always sent so a
      // full save persists the disabled state instead of leaving it untouched.
      formData.append(
        'idleTimeoutMinutes',
        data.idleTimeoutMinutes == null ? '' : String(data.idleTimeoutMinutes),
      );
      formData.append('screenLockMode', data.screenLockMode || 'overlay');
      formData.append(
        'qrOrdersRequireValidation',
        data.qrOrdersRequireValidation ? 'true' : 'false',
      );
      formData.append(
        'takeawayOrdersDirectToKitchen',
        data.takeawayOrdersDirectToKitchen ? 'true' : 'false',
      );
      formData.append(
        'categoryIllustrations',
        data.categoryIllustrations === false ? 'false' : 'true',
      );
      // Opening hours (always sent on a full settings save)
      formData.append('openingHours', JSON.stringify(data.openingHours ?? {}));

      const result = await actionUpdateTenantSettings(formData);

      if (result.success) {
        // What was just saved becomes the new baseline: the "save changes" bar
        // must disappear instead of claiming unsaved changes.
        form.reset(data);
        setSavedSoundId(selectedSoundId);
        toast({
          title: t('settingsUpdated'),
          description: t('settingsSavedSuccess'),
        });
      } else {
        // Le serveur dit POURQUOI il refuse (ex : "La description ne doit pas
        // depasser 500 caracteres"). Ce message etait jete au profit d'un
        // "Une erreur est survenue" generique, et la raison ne se lisait que
        // dans la console (audit 2026-11-10, C-070).
        toast({
          title: tc('error'),
          description: result.error || t('settingsSaveError'),
          variant: 'destructive',
        });
      }
    } catch (error) {
      logger.error('Failed to save settings', error);
      toast({
        title: tc('error'),
        description: t('settingsSaveError'),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const soundChanged = selectedSoundId !== savedSoundId;
  const hasUnsavedChanges = form.formState.isDirty || soundChanged;

  return {
    form,
    logoPreview,
    saving,
    selectedSoundId,
    setSelectedSoundId,
    hasUnsavedChanges,
    handleLogoChange,
    handleLogoRemove,
    onSubmit,
    onValidationError,
  };
}
