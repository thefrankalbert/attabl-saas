'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { FONCTIONS, type Fonction } from '@/lib/validations/beta-feedback.schema';
import { BetaIconTile } from './BetaIconTile';
import { FONCTION_ICONS } from './beta-config';

interface BetaFonctionsPickerProps {
  labelledBy: string;
  value: Fonction[];
  onChange: (value: Fonction[]) => void;
}

/** Multi-selection des fonctions testees : une carte a cocher par fonction, tuile d'icone comprise. */
export function BetaFonctionsPicker({ labelledBy, value, onChange }: BetaFonctionsPickerProps) {
  const t = useTranslations('betaFeedback');
  return (
    <ToggleGroup
      type="multiple"
      aria-labelledby={labelledBy}
      value={value}
      onValueChange={(v) => onChange(v as Fonction[])}
      className="grid w-full grid-cols-2 gap-2"
    >
      {FONCTIONS.map((f) => (
        <ToggleGroupItem
          key={f}
          value={f}
          className="group h-auto min-h-[48px] justify-start gap-2 whitespace-normal rounded-xl border border-zinc-200 bg-white p-2 sm:gap-3 text-left text-sm font-semibold text-zinc-950 shadow-none first:rounded-xl last:rounded-xl hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 data-[state=on]:border-zinc-900 data-[state=on]:bg-zinc-50 data-[state=on]:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-50 dark:data-[state=on]:border-zinc-50 dark:data-[state=on]:bg-zinc-900 dark:data-[state=on]:text-zinc-50"
        >
          <BetaIconTile
            icon={FONCTION_ICONS[f]}
            className="size-8 max-[359px]:hidden group-data-[state=on]:border-zinc-900 group-data-[state=on]:from-zinc-900 group-data-[state=on]:to-zinc-800 group-data-[state=on]:text-zinc-50 dark:group-data-[state=on]:border-zinc-50 dark:group-data-[state=on]:from-zinc-50 dark:group-data-[state=on]:to-zinc-200 dark:group-data-[state=on]:text-zinc-900"
          />
          <span className="min-w-0 flex-1 whitespace-nowrap leading-tight">
            {t(`functions.${f}`)}
          </span>
          <HugeiconsIcon
            icon={Tick02Icon}
            size={16}
            strokeWidth={2}
            className="shrink-0 opacity-0 max-sm:hidden transition-opacity group-data-[state=on]:opacity-100"
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
