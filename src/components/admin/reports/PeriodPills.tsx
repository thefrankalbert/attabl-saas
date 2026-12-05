'use client';

import { useTranslations } from 'next-intl';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PERIOD_PILLS } from './reports.types';
import type { Period } from './reports.types';

interface PeriodPillsProps {
  period: Period;
  setPeriod: (p: Period) => void;
}

/** Selecteur de periode des rapports (aujourd'hui, 7, 30, 90 jours): onglets segmentes, comme le graphique du tableau de bord. */
export function PeriodPills({ period, setPeriod }: PeriodPillsProps) {
  const t = useTranslations('reports');
  return (
    <Tabs value={period} onValueChange={(next) => setPeriod(next as Period)} className="max-w-full">
      <TabsList
        aria-label={t('periodGroupLabel')}
        className="max-w-full justify-start overflow-x-auto"
      >
        {PERIOD_PILLS.map((pill) => (
          <TabsTrigger key={pill.value} value={pill.value}>
            {t(pill.labelKey)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
