'use client';

import { Input } from '@/components/ui/input';
import { Location01Icon } from '@hugeicons/core-free-icons';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { FieldError } from '@/components/ui/field';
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
          wide
          label={t('fullAddress')}
          htmlFor="address"
          hint={errors.address ? <FieldError>{errors.address.message}</FieldError> : undefined}
        >
          <Input
            id="address"
            {...register('address')}
            placeholder={t('addressPlaceholder')}
            className="w-full"
          />
        </SettingRow>
        <SettingRow
          wide
          label={t('city')}
          htmlFor="city"
          hint={errors.city ? <FieldError>{errors.city.message}</FieldError> : undefined}
        >
          <Input
            id="city"
            {...register('city')}
            placeholder={t('cityPlaceholder')}
            className="w-full"
          />
        </SettingRow>
        <SettingRow
          wide
          label={t('country')}
          htmlFor="country"
          hint={errors.country ? <FieldError>{errors.country.message}</FieldError> : undefined}
        >
          <Input
            id="country"
            {...register('country')}
            placeholder={t('countryPlaceholder')}
            className="w-full"
          />
        </SettingRow>
        <SettingRow
          wide
          label={t('phone')}
          htmlFor="phone"
          hint={errors.phone ? <FieldError>{errors.phone.message}</FieldError> : undefined}
        >
          <Input
            id="phone"
            {...register('phone')}
            placeholder={t('phonePlaceholder')}
            className="w-full"
          />
        </SettingRow>
      </SettingsGroup>
    </TabsContent>
  );
}
