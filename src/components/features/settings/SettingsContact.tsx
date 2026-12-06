'use client';

import { Input } from '@/components/ui/input';
import { Location01Icon } from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { TabsContent } from '@/components/ui/tabs';
import type { UseFormReturn } from 'react-hook-form';
import type { SettingsFormValues } from '@/hooks/useSettingsData';

// --- Types -------------------------------------------------

interface SettingsContactProps {
  form: UseFormReturn<SettingsFormValues>;
  t: (key: string) => string;
}

// --- Component ---------------------------------------------

export default function SettingsContact({ form, t }: SettingsContactProps) {
  const {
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
        <SettingRow
          label={t('country')}
          htmlFor="country"
          hint={
            errors.country ? (
              <p className="mt-0.5 text-xs text-status-error">{errors.country.message}</p>
            ) : undefined
          }
        >
          <Input
            id="country"
            {...register('country')}
            placeholder={t('countryPlaceholder')}
            className="w-full lg:w-72"
          />
        </SettingRow>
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
