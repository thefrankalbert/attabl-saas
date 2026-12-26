'use client';

import { Input } from '@/components/ui/input';
import { Location01Icon } from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TabsContent } from '@/components/ui/tabs';
import { normalizeCountry } from '@/lib/timezones';
import { findSettingsCountry, SETTINGS_COUNTRIES } from '@/lib/validations/platform-client.schema';
import { useLocale } from 'next-intl';
import { Controller, type UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

// --- Types -------------------------------------------------

interface SettingsContactProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
}

// --- Component ---------------------------------------------

export default function SettingsContact({ form, t }: SettingsContactProps) {
  const countryNames = new Intl.DisplayNames([useLocale()], { type: 'region' });
  const {
    control,
    register,
    formState: { errors },
  } = form;

  return (
    <TabsContent value="contact" className="mt-0">
      <SettingsGroup icon={Location01Icon} title={t('tabContact')}>
        <SettingRow
          label={t('fullAddress')}
          htmlFor="address"
          hint={
            errors.address ? (
              <p className="mt-0.5 text-xs text-status-error">{errors.address.message}</p>
            ) : undefined
          }
        >
          <Input
            id="address"
            {...register('address')}
            placeholder={t('addressPlaceholder')}
            className="w-full lg:w-72"
          />
        </SettingRow>
        <SettingRow
          label={t('city')}
          htmlFor="city"
          hint={
            errors.city ? (
              <p className="mt-0.5 text-xs text-status-error">{errors.city.message}</p>
            ) : undefined
          }
        >
          <Input
            id="city"
            {...register('city')}
            placeholder={t('cityPlaceholder')}
            className="w-full lg:w-72"
          />
        </SettingRow>
        <Controller
          name="country"
          control={control}
          render={({ field }) => {
            const known = findSettingsCountry(field.value);
            return (
              <SettingRow
                label={t('country')}
                htmlFor="country"
                hint={
                  field.value && !known ? (
                    <p className="mt-0.5 text-xs text-status-error">{t('countryUnknown')}</p>
                  ) : undefined
                }
              >
                <Select value={known ?? ''} onValueChange={field.onChange}>
                  <SelectTrigger id="country" ref={field.ref} className="w-full lg:w-72">
                    {/* Un nom non reconnu reste lisible, a la place de l'invite. */}
                    <SelectValue placeholder={field.value || t('countryPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent className="max-h-[var(--radix-select-content-available-height)]">
                    {SETTINGS_COUNTRIES.map((name) => (
                      <SelectItem key={name} value={name}>
                        {countryNames.of(normalizeCountry(name))?.replace(/\u2019/g, "'")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingRow>
            );
          }}
        />
        <SettingRow
          label={t('phone')}
          htmlFor="phone"
          hint={
            errors.phone ? (
              <p className="mt-0.5 text-xs text-status-error">{errors.phone.message}</p>
            ) : undefined
          }
        >
          <Input
            id="phone"
            {...register('phone')}
            placeholder={t('phonePlaceholder')}
            className="w-full lg:w-72"
          />
        </SettingRow>
      </SettingsGroup>
    </TabsContent>
  );
}
