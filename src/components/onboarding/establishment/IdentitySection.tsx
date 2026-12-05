'use client';

import {
  Coffee02Icon,
  CookingPotIcon,
  CroissantIcon,
  DeliveryTruck01Icon,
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
import { TeamSizePicker } from '@/components/shared/TeamSizePicker';
import type { OnboardingData } from '@/app/onboarding/page';
import {
  ESTABLISHMENT_TYPE_LABEL_KEY,
  ONBOARDING_ESTABLISHMENT_TYPES,
  TEAM_SIZE_LABEL_KEY,
  type OnboardingEstablishmentType,
} from '@/lib/establishment-types';

import { Ico, Row } from '../onboarding-ui';

// Une icone par type : le controle d'exhaustivite casse la compilation si un
// type de la liste commune n'a pas son icone.
const ESTABLISHMENT_TYPE_ICON = {
  restaurant: Restaurant01Icon,
  hotel: Hotel01Icon,
  bar: DrinkIcon,
  cafe: Coffee02Icon,
  fastfood: Hamburger01Icon,
  street: DeliveryTruck01Icon,
  bakery: CroissantIcon,
  dark_kitchen: CookingPotIcon,
  other: Store01Icon,
} as const satisfies Record<OnboardingEstablishmentType, IconSvgElement>;

const establishmentTypes: { id: string; icon: IconSvgElement; titleKey: string }[] =
  ONBOARDING_ESTABLISHMENT_TYPES.map((id) => ({
    id,
    icon: ESTABLISHMENT_TYPE_ICON[id],
    titleKey: ESTABLISHMENT_TYPE_LABEL_KEY[id],
  }));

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
                <span className="flex min-w-0 items-center gap-2">
                  <Ico icon={type.icon} className="shrink-0 text-app-text-secondary" />
                  <span className="min-w-0 whitespace-normal break-words">{t(type.titleKey)}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <FieldSeparator />

      {/* Team size (optional: no suggestion when left unanswered) */}
      <Row label={t('teamSizeQuestion')} hint={t('teamSizeHint')} labelId="team-size-label">
        <TeamSizePicker
          value={data.teamSize}
          onChange={(size) => updateData({ teamSize: size })}
          labelledBy="team-size-label"
          label={(size) => t(TEAM_SIZE_LABEL_KEY[size])}
        />
      </Row>
    </FieldGroup>
  );
}
