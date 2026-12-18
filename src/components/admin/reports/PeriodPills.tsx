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
    <Tabs
      value={period}
      onValueChange={(next) => setPeriod(next as Period)}
      className="w-full max-w-full lg:w-auto"
    >
      {/* Sous lg: grille 2x2, aucun libelle coupe ni orphelin. */}
      <TabsList
        aria-label={t('periodGroupLabel')}
        className="grid h-auto w-full grid-cols-2 lg:flex lg:w-auto lg:justify-start"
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
