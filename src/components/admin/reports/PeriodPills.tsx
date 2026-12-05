'use client';

import { useTranslations } from 'next-intl';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PERIOD_PILLS } from './reports.types';
import type { Period } from './reports.types';

interface PeriodPillsProps {
  period: Period;
  setPeriod: (p: Period) => void;
}

/** Selecteur de periode des rapports (aujourd'hui, 7, 30, 90 jours): memes puces que les listes. */
export function PeriodPills({ period, setPeriod }: PeriodPillsProps) {
  const t = useTranslations('reports');
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={period}
      // Radix renvoie '' quand on reclique la puce active: la periode reste choisie.
      onValueChange={(next) => {
        if (next) setPeriod(next as Period);
      }}
      aria-label={t('periodLabel')}
      className="w-max max-w-full overflow-x-auto"
    >
      {PERIOD_PILLS.map((pill) => (
        <ToggleGroupItem
          key={pill.value}
          value={pill.value}
          className="flex-none border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
        >
          {t(pill.labelKey)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
