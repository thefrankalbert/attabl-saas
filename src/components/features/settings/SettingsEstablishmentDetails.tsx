'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { FieldGroup, FieldLegend, FieldSet } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { SettingRow } from '@/components/admin/shared/SettingRow';
import { NumberStepper } from '@/components/onboarding/establishment/controls';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';
import type { EstablishmentDetails } from '@/lib/validations/establishment-details.schema';
import { DEFAULT_CAPACITY } from '@/services/table-config.types';
import { isTypeSansDetails } from '@/lib/establishment-types';

/**
 * The type-specific details asked during the onboarding (stars, restaurant,
 * terrace, wifi, registers, delivery, capacity), editable here so the owner
 * never has to redo the onboarding to change them. Same controls, same
 * bounds and same labels as the onboarding screen.
 */
export default function SettingsEstablishmentDetails({
  form,
}: {
  form: UseFormReturn<SettingsFormValues>;
}) {
  const t = useTranslations('onboarding');
  const type = form.watch('establishmentType') || 'restaurant';
  const details: EstablishmentDetails = form.watch('establishmentDetails') ?? {};

  // Vente de rue, boulangerie, cuisine sans salle : aucun detail propre. Le rendu
  // vide est voulu (et teste), pas un oubli.
  if (isTypeSansDetails(type)) return null;

  const update = (patch: Partial<EstablishmentDetails>) => {
    form.setValue(
      'establishmentDetails',
      { ...details, ...patch },
      { shouldDirty: true, shouldValidate: true },
    );
  };

  const toggle = (key: 'hasRestaurant' | 'hasTerrace' | 'hasWifi' | 'hasDelivery') => (
    <SettingRow inline label={t(key)} htmlFor={`settings-${key}`}>
      <Switch
        id={`settings-${key}`}
        checked={!!details[key]}
        onCheckedChange={(checked) => update({ [key]: checked })}
      />
    </SettingRow>
  );

  let fields: React.ReactNode = null;
  if (type === 'restaurant') {
    fields = (
      <NumberStepper
        label={t('totalCapacity')}
        // C-079: sans saisie, "1" s'affichait pour 10 tables. On affiche
        // l'estimation des tables (2 places chacune).
        value={
          details.totalCapacity ?? Math.max(1, (form.watch('tableCount') ?? 0) * DEFAULT_CAPACITY)
        }
        min={1}
        max={9999}
        onChange={(val) => update({ totalCapacity: val })}
      />
    );
  } else if (type === 'hotel') {
    fields = (
      <>
        <NumberStepper
          label={t('roomCountLabel')}
          value={form.watch('tableCount') ?? 1}
          min={1}
          max={500}
          onChange={(val) =>
            form.setValue('tableCount', val, { shouldDirty: true, shouldValidate: true })
          }
        />
        <SettingRow label={t('starRating')}>
          <div className="flex gap-1.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <Button
                key={star}
                type="button"
                variant="outline"
                aria-label={`${t('starRating')} ${star}`}
                aria-pressed={(details.starRating || 0) >= star}
                onClick={() => update({ starRating: star })}
                className={`h-11 w-11 p-0 text-lg ${
                  (details.starRating || 0) >= star
                    ? 'bg-app-hover text-app-text ring-1 ring-accent'
                    : 'text-app-text-muted'
                }`}
              >
                ★
              </Button>
            ))}
          </div>
        </SettingRow>
        {toggle('hasRestaurant')}
      </>
    );
  } else if (type === 'bar') {
    fields = toggle('hasTerrace');
  } else if (type === 'cafe') {
    fields = toggle('hasWifi');
  } else if (type === 'fastfood') {
    fields = (
      <>
        <NumberStepper
          label={t('registerCount')}
          value={details.registerCount ?? 1}
          min={1}
          max={100}
          onChange={(val) => update({ registerCount: val })}
        />
        {toggle('hasDelivery')}
      </>
    );
  }

  if (!fields) return null;

  return (
    <FieldSet className="gap-0">
      <FieldLegend variant="label">{t('typeSpecificLabel')}</FieldLegend>
      <FieldGroup className="gap-3">{fields}</FieldGroup>
    </FieldSet>
  );
}
