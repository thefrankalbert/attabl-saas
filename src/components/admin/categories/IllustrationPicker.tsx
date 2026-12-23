'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  ILLUSTRATION_KEYS,
  illustrationIconValue,
  illustrationSrc,
} from '@/components/tenant/client/category-illustration';

interface IllustrationPickerProps {
  value: string | null;
  onChange: (value: string) => void;
}

export function IllustrationPicker({ value, onChange }: IllustrationPickerProps) {
  const t = useTranslations('categories');
  return (
    <ToggleGroup
      type="single"
      value={value ?? ''}
      // Recliquer l'image choisie ne la deselectionne pas.
      onValueChange={(next) => next && onChange(next)}
      aria-label={t('illustrationLibrary')}
      className="grid w-full grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6"
    >
      {ILLUSTRATION_KEYS.map((key) => (
        <ToggleGroupItem
          key={key}
          value={illustrationIconValue(key)}
          aria-label={t(`art_${key}`)}
          title={t(`art_${key}`)}
          className="h-auto min-h-[44px] flex-col gap-1 whitespace-normal rounded-lg border border-app-border bg-white p-1.5 text-center data-[state=on]:border-app-text data-[state=on]:bg-white data-[state=on]:ring-2 data-[state=on]:ring-app-text"
        >
          <Image
            src={illustrationSrc(key)}
            alt=""
            width={96}
            height={96}
            unoptimized
            className="h-auto w-full"
          />
          <span className="line-clamp-2 h-8 text-xs font-medium leading-tight text-neutral-900">
            {t(`art_${key}`)}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
