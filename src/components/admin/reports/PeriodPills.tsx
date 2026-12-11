'use client';

import { useTranslations } from 'next-intl';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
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
      {/* ScrollArea shadcn: a 768 px barre depliee, "90 derniers jours" etait coupe net. */}
      <ScrollArea type="auto" className="max-w-full pb-3">
        <TabsList aria-label={t('periodGroupLabel')} className="w-max justify-start">
          {PERIOD_PILLS.map((pill) => (
            <TabsTrigger key={pill.value} value={pill.value}>
              {t(pill.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </Tabs>
  );
}
