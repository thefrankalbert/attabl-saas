'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DeviceProvider } from '@/contexts/DeviceContext';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import {
  NO_EXPERIENCE_FILTER,
  NO_IDEA_FILTER,
  computeStats,
  filterExperiences,
  filterIdeas,
  splitRows,
  type ExperienceFilters,
  type IdeaFilters,
} from './beta-feedback-data';
import { BetaFeedbackDetail } from './BetaFeedbackDetail';
import { ExperienceFiltersBar, IdeaFiltersBar } from './BetaFeedbackFilters';
import { BetaFeedbackStats } from './BetaFeedbackStats';
import { ExperienceTable, IdeaTable } from './BetaFeedbackTables';

interface BetaFeedbackConsoleProps {
  rows: BetaFeedbackRow[];
  loadFailed: boolean;
}

export function BetaFeedbackConsole({ rows, loadFailed }: BetaFeedbackConsoleProps) {
  const t = useTranslations('admin.platform.betaFeedback');
  const [experienceFilters, setExperienceFilters] =
    useState<ExperienceFilters>(NO_EXPERIENCE_FILTER);
  const [ideaFilters, setIdeaFilters] = useState<IdeaFilters>(NO_IDEA_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { experiences, ideas } = useMemo(() => splitRows(rows), [rows]);
  const stats = useMemo(() => computeStats(rows), [rows]);
  const shownExperiences = useMemo(
    () => filterExperiences(experiences, experienceFilters),
    [experiences, experienceFilters],
  );
  const shownIdeas = useMemo(() => filterIdeas(ideas, ideaFilters), [ideas, ideaFilters]);
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const newExperiences = experiences.filter((r) => r.statut === 'nouveau').length;
  const newIdeas = ideas.filter((r) => r.statut === 'nouveau').length;

  // Meme coquille que PlatformConsole : shell plein ecran hors de tout shell admin,
  // <main#main-content> est le seul conteneur scrollable.
  return (
    <DeviceProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text dark:[--color-status-success:oklch(0.7_0.15_150)] dark:[--color-status-warning:#fbbf24] dark:[--color-status-error:#f87171] dark:[--color-status-info:#60a5fa]">
        <header className="flex flex-col gap-3 border-b border-app-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-col gap-0.5">
            <h1 className="text-lg font-semibold sm:text-xl">{t('title')}</h1>
            <p className="text-sm text-app-text-secondary">{t('subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/platform"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border px-4 text-sm text-app-text-secondary transition-colors hover:bg-app-hover"
            >
              {t('back')}
            </Link>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
            {loadFailed && (
              <p
                role="alert"
                className="rounded-xl border border-app-border bg-status-error-bg px-4 py-3 text-sm text-status-error"
              >
                {t('loadFailed')}
              </p>
            )}
            <BetaFeedbackStats stats={stats} />
            <Tabs defaultValue="experiences" className="flex flex-col gap-4">
              <TabsList className="h-auto w-full justify-start sm:w-fit">
                <TabsTrigger value="experiences" className="min-h-[40px] gap-2 px-4">
                  {t('tabs.experiences')}
                  {newExperiences > 0 && (
                    <Badge variant="info">
                      <span aria-hidden="true">{newExperiences}</span>
                      <span className="sr-only">{t('newInTab', { count: newExperiences })}</span>
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="ideas" className="min-h-[40px] gap-2 px-4">
                  {t('tabs.ideas')}
                  {newIdeas > 0 && (
                    <Badge variant="info">
                      <span aria-hidden="true">{newIdeas}</span>
                      <span className="sr-only">{t('newInTab', { count: newIdeas })}</span>
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="experiences" className="mt-0 flex flex-col gap-4">
                <ExperienceFiltersBar filters={experienceFilters} onChange={setExperienceFilters} />
                <p className="text-xs text-app-text-muted" aria-live="polite">
                  {t('results', { count: shownExperiences.length, total: experiences.length })}
                </p>
                <ExperienceTable
                  rows={shownExperiences}
                  totalCount={experiences.length}
                  onOpen={setSelectedId}
                />
              </TabsContent>

              <TabsContent value="ideas" className="mt-0 flex flex-col gap-4">
                <IdeaFiltersBar filters={ideaFilters} onChange={setIdeaFilters} />
                <p className="text-xs text-app-text-muted" aria-live="polite">
                  {t('results', { count: shownIdeas.length, total: ideas.length })}
                </p>
                <IdeaTable rows={shownIdeas} totalCount={ideas.length} onOpen={setSelectedId} />
              </TabsContent>
            </Tabs>
          </div>
        </main>
        <BetaFeedbackDetail row={selected} onClose={() => setSelectedId(null)} />
      </div>
    </DeviceProvider>
  );
}
