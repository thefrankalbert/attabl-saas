'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TeamSizePicker } from '@/components/shared/TeamSizePicker';
import {
  Check,
  Coffee,
  CookingPot,
  Croissant,
  Flame,
  Hotel,
  Building2,
  Truck,
  UtensilsCrossed,
  Wine,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { OnboardingData } from '@/app/onboarding/page';
import {
  ESTABLISHMENT_TYPE_LABEL_KEY,
  ONBOARDING_ESTABLISHMENT_TYPES,
  TEAM_SIZE_LABEL_KEY,
  type OnboardingEstablishmentType,
} from '@/lib/establishment-types';

// Une icone par type : le controle d'exhaustivite casse la compilation si un
// type de la liste commune n'a pas son icone.
const ESTABLISHMENT_TYPE_ICON = {
  restaurant: UtensilsCrossed,
  hotel: Hotel,
  bar: Wine,
  cafe: Coffee,
  fastfood: Flame,
  street: Truck,
  bakery: Croissant,
  dark_kitchen: CookingPot,
  other: Building2,
} as const satisfies Record<OnboardingEstablishmentType, unknown>;

const establishmentTypes = ONBOARDING_ESTABLISHMENT_TYPES.map((id) => ({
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
    <div className="space-y-4 [@media(min-height:820px)]:space-y-6">
      {/* Name */}
      <div>
        <Label
          htmlFor="tenantName"
          className="mb-2 block text-xs font-medium text-app-text-secondary"
        >
          {t('nameLabel')}
        </Label>
        <Input
          id="tenantName"
          type="text"
          placeholder={t('namePlaceholder')}
          value={data.tenantName}
          onChange={(e) => updateData({ tenantName: e.target.value })}
          className="h-10 rounded-lg border-app-border bg-app-elevated px-3.5 text-base md:text-sm shadow-sm focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15"
        />
      </div>

      {/* Establishment type */}
      <div>
        <Label className="mb-2 block text-xs font-medium text-app-text-secondary">
          {t('establishmentTypeQuestion')}
        </Label>
        <div className="grid grid-cols-2 gap-2">
          {establishmentTypes.map((type) => {
            const Icon = type.icon;
            const isSelected = data.establishmentType === type.id;
            return (
              <Button
                key={type.id}
                type="button"
                variant="ghost"
                onClick={() => updateData({ establishmentType: type.id })}
                className={`group h-auto min-w-0 justify-start gap-2.5 whitespace-normal rounded-lg px-3 py-2 text-left transition-all duration-150 [@media(min-height:820px)]:py-2.5 ${
                  isSelected
                    ? 'bg-app-hover shadow-sm ring-1 ring-accent hover:bg-app-hover'
                    : 'border border-app-border bg-app-elevated hover:border-app-border-hover hover:bg-app-hover'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors ${
                    isSelected ? 'bg-app-card' : 'bg-app-card'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${isSelected ? 'text-app-text' : 'text-app-text-muted'}`}
                  />
                </span>
                <span
                  className={`min-w-0 break-words text-sm font-medium ${
                    isSelected ? 'text-app-text' : 'text-app-text-secondary'
                  }`}
                >
                  {t(type.titleKey)}
                </span>
                {isSelected && <Check className="ml-auto h-4 w-4 shrink-0 text-app-text" />}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Team size (optional: no suggestion when left unanswered) */}
      <div>
        <Label
          id="team-size-label"
          className="mb-2 block text-xs font-medium text-app-text-secondary"
        >
          {t('teamSizeQuestion')}
        </Label>
        <TeamSizePicker
          value={data.teamSize}
          onChange={(size) => updateData({ teamSize: size })}
          labelledBy="team-size-label"
          label={(size) => t(TEAM_SIZE_LABEL_KEY[size])}
        />
        <p className="mt-2 text-xs text-app-text-muted">{t('teamSizeHint')}</p>
      </div>
    </div>
  );
}
