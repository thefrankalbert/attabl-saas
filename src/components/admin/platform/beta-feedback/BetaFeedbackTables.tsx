'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import type { ExperienceRow, IdeaRow } from './beta-feedback-data';
import { useExperienceColumns, useIdeaColumns } from './BetaFeedbackColumns';
import {
  FunctionBadges,
  ImportanceBadge,
  NoteBadge,
  SeverityBadge,
  StatusBadge,
} from './BetaFeedbackBadges';

interface TableProps<T> {
  rows: T[];
  /** Nombre de lignes avant filtre : distingue "rien encore" de "rien ne correspond". */
  totalCount: number;
  onOpen: (id: string) => void;
}

function useShortDate() {
  const locale = useLocale();
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' });
}

function OpenButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      aria-label={t('openFor', { name })}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      {t('open')}
    </Button>
  );
}

const CARD = 'flex flex-col gap-2 rounded-xl border border-app-border bg-app-card p-4';

export function ExperienceTable({ rows, totalCount, onOpen }: TableProps<ExperienceRow>) {
  const t = useTranslations('admin.platform.betaFeedback');
  const date = useShortDate();
  const columns = useExperienceColumns(onOpen);
  return (
    <ResponsiveDataTable
      columns={columns}
      data={rows}
      pageSize={25}
      storageKey="beta-feedback-experiences"
      cardsBelowXl
      emptyMessage={totalCount > 0 ? t('emptyFiltered') : t('emptyExperiences')}
      onRowClick={(r) => onOpen(r.id)}
      mobileConfig={{
        renderCard: (r) => (
          <div className={CARD}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{r.prenom}</span>
              <span className="text-xs text-app-text-muted">
                {date.format(new Date(r.created_at))}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <NoteBadge value={r.note_globale} />
              <SeverityBadge value={r.gravite} />
              <StatusBadge value={r.statut} />
            </div>
            <FunctionBadges values={r.fonctions_testees} />
            <OpenButton name={r.prenom} onOpen={() => onOpen(r.id)} />
          </div>
        ),
      }}
    />
  );
}

export function IdeaTable({ rows, totalCount, onOpen }: TableProps<IdeaRow>) {
  const t = useTranslations('admin.platform.betaFeedback');
  const date = useShortDate();
  const columns = useIdeaColumns(onOpen);
  return (
    <ResponsiveDataTable
      columns={columns}
      data={rows}
      pageSize={25}
      storageKey="beta-feedback-ideas"
      emptyMessage={totalCount > 0 ? t('emptyFiltered') : t('emptyIdeas')}
      onRowClick={(r) => onOpen(r.id)}
      mobileConfig={{
        renderCard: (r) => (
          <div className={CARD}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{r.prenom}</span>
              <span className="text-xs text-app-text-muted">
                {date.format(new Date(r.created_at))}
              </span>
            </div>
            <p className="line-clamp-2 break-words text-sm">{r.titre}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <ImportanceBadge value={r.importance} />
              <StatusBadge value={r.statut} />
            </div>
            <OpenButton name={r.prenom} onOpen={() => onOpen(r.id)} />
          </div>
        ),
      }}
    />
  );
}
