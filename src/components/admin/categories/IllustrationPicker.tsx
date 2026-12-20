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
      className="grid w-full grid-cols-4 gap-2 sm:grid-cols-6"
    >
      {ILLUSTRATION_KEYS.map((key) => (
        <ToggleGroupItem
          key={key}
          value={illustrationIconValue(key)}
          aria-label={t(`art_${key}`)}
          title={t(`art_${key}`)}
          className="h-auto rounded-lg border border-app-border bg-white p-1 data-[state=on]:border-app-text data-[state=on]:bg-white data-[state=on]:ring-2 data-[state=on]:ring-app-text"
        >
          <Image
            src={illustrationSrc(key)}
            alt=""
            width={96}
            height={96}
            unoptimized
            className="h-auto w-full"
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
