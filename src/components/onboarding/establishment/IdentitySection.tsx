'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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
import { TEAM_SIZES, TEAM_SIZE_LABEL_KEY, type TeamSize } from '@/lib/establishment-types';

const establishmentTypes = [
  { id: 'restaurant', icon: UtensilsCrossed, titleKey: 'typeRestaurant' },
  { id: 'hotel', icon: Hotel, titleKey: 'typeHotel' },
  { id: 'bar', icon: Wine, titleKey: 'typeBar' },
  { id: 'cafe', icon: Coffee, titleKey: 'typeCafe' },
  { id: 'fastfood', icon: Flame, titleKey: 'typeFastfood' },
  { id: 'street', icon: Truck, titleKey: 'typeStreet' },
  { id: 'bakery', icon: Croissant, titleKey: 'typeBakery' },
  { id: 'dark_kitchen', icon: CookingPot, titleKey: 'typeDarkKitchen' },
  { id: 'other', icon: Building2, titleKey: 'typeOther' },
] as const;

export function IdentitySection({
  data,
  updateData,
}: {
  data: OnboardingData;
  updateData: (data: Partial<OnboardingData>) => void;
}) {
  const t = useTranslations('onboarding');

  return (
    <div className="space-y-6">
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
                className={`group h-auto justify-start gap-3 rounded-lg px-3 py-2.5 text-left transition-all duration-150 ${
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
                  className={`text-sm font-medium ${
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
        <ToggleGroup
          type="single"
          variant="outline"
          value={data.teamSize ?? ''}
          onValueChange={(value) => {
            if (value) updateData({ teamSize: value as TeamSize });
          }}
          aria-labelledby="team-size-label"
          className="w-full gap-2"
        >
          {TEAM_SIZES.map((size) => (
            <ToggleGroupItem key={size} value={size} className="min-h-[44px] flex-1">
              {t(TEAM_SIZE_LABEL_KEY[size])}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="mt-2 text-xs text-app-text-muted">{t('teamSizeHint')}</p>
      </div>
    </div>
  );
}
