'use client';

import {
  Coffee02Icon,
  DrinkIcon,
  Hamburger01Icon,
  Hotel01Icon,
  Restaurant01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { useTranslations } from 'next-intl';

import { FieldGroup, FieldSeparator } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { OnboardingData } from '@/app/onboarding/page';

import { Ico, Row } from '../onboarding-ui';

export const establishmentTypes: { id: string; icon: IconSvgElement; titleKey: string }[] = [
  { id: 'restaurant', icon: Restaurant01Icon, titleKey: 'typeRestaurant' },
  { id: 'hotel', icon: Hotel01Icon, titleKey: 'typeHotel' },
  { id: 'bar', icon: DrinkIcon, titleKey: 'typeBar' },
  { id: 'cafe', icon: Coffee02Icon, titleKey: 'typeCafe' },
  { id: 'fastfood', icon: Hamburger01Icon, titleKey: 'typeFastfood' },
  { id: 'other', icon: Store01Icon, titleKey: 'typeOther' },
];

export function IdentitySection({
  data,
  updateData,
}: {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}) {
  const t = useTranslations('onboarding');

  return (
    <FieldGroup>
      {/* Name */}
      <Row label={t('nameLabel')} hint={t('nameHint')} htmlFor="tenantName">
        <Input
          id="tenantName"
          type="text"
          placeholder={t('namePlaceholder')}
          value={data.tenantName}
          onChange={(e) => updateData({ tenantName: e.target.value })}
        />
      </Row>
      <FieldSeparator />

      {/* Establishment type */}
      <Row label={t('stepEstablishment')} hint={t('typeHint')} htmlFor="establishmentType">
        <Select
          value={data.establishmentType}
          onValueChange={(v) => updateData({ establishmentType: v })}
        >
          <SelectTrigger id="establishmentType" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {establishmentTypes.map((type) => (
              <SelectItem key={type.id} value={type.id}>
                <span className="flex items-center gap-2">
                  <Ico icon={type.icon} className="text-app-text-secondary" />
                  {t(type.titleKey)}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
    </FieldGroup>
  );
}
