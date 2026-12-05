'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ColumnDef } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { SortableHeader } from '@/components/admin/ResponsiveDataTable';
import type { ExperienceRow, IdeaRow } from './beta-feedback-data';
import {
  FunctionBadges,
  ImportanceBadge,
  NoteBadge,
  SeverityBadge,
  StatusBadge,
} from './BetaFeedbackBadges';

function useDateFormat() {
  const locale = useLocale();
  return useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );
}

/** Colonnes communes : la date triable, le bouton "Ouvrir" (chemin clavier, la ligne cliquable reste pour la souris). */
function useCommonColumns<T extends ExperienceRow | IdeaRow>(onOpen: (id: string) => void) {
  const t = useTranslations('admin.platform.betaFeedback');
  const date = useDateFormat();
  return useMemo(
    () => ({
      date: {
        accessorKey: 'created_at',
        header: ({ column }) => <SortableHeader column={column}>{t('colDate')}</SortableHeader>,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-app-text-secondary">
            {date.format(new Date(row.original.created_at))}
          </span>
        ),
      } satisfies ColumnDef<T, unknown>,
      name: {
        accessorKey: 'prenom',
        header: t('colName'),
        cell: ({ row }) => <span className="font-medium">{row.original.prenom}</span>,
      } satisfies ColumnDef<T, unknown>,
      status: {
        accessorKey: 'statut',
        header: t('colStatus'),
        cell: ({ row }) => <StatusBadge value={row.original.statut} />,
      } satisfies ColumnDef<T, unknown>,
      actions: {
        id: 'actions',
        header: () => <span className="sr-only">{t('colActions')}</span>,
        cell: ({ row }) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('openFor', { name: row.original.prenom })}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(row.original.id);
            }}
          >
            {t('open')}
          </Button>
        ),
      } satisfies ColumnDef<T, unknown>,
    }),
    [t, date, onOpen],
  );
}

export function useExperienceColumns(
  onOpen: (id: string) => void,
): ColumnDef<ExperienceRow, unknown>[] {
  const t = useTranslations('admin.platform.betaFeedback');
  const c = useCommonColumns<ExperienceRow>(onOpen);
  return useMemo(
    () => [
      c.date,
      c.name,
      {
        accessorKey: 'note_globale',
        header: t('colNote'),
        cell: ({ row }) => <NoteBadge value={row.original.note_globale} />,
      },
      {
        accessorKey: 'fonctions_testees',
        header: t('colFunctions'),
        cell: ({ row }) => <FunctionBadges values={row.original.fonctions_testees} />,
      },
      {
        accessorKey: 'gravite',
        header: t('colBlocage'),
        cell: ({ row }) => <SeverityBadge value={row.original.gravite} />,
      },
      {
        accessorKey: 'appareil',
        header: t('colDevice'),
        cell: ({ row }) => (
          <span className="text-app-text-secondary">
            {row.original.appareil ? t(`devices.${row.original.appareil}`) : ''}
          </span>
        ),
      },
      c.status,
      c.actions,
    ],
    [t, c],
  );
}

export function useIdeaColumns(onOpen: (id: string) => void): ColumnDef<IdeaRow, unknown>[] {
  const t = useTranslations('admin.platform.betaFeedback');
  const c = useCommonColumns<IdeaRow>(onOpen);
  return useMemo(
    () => [
      c.date,
      c.name,
      {
        accessorKey: 'titre',
        header: t('colTitle'),
        cell: ({ row }) => (
          <span className="line-clamp-2 max-w-[28rem] break-words">{row.original.titre}</span>
        ),
      },
      {
        accessorKey: 'importance',
        header: t('colImportance'),
        cell: ({ row }) => <ImportanceBadge value={row.original.importance} />,
      },
      c.status,
      c.actions,
    ],
    [t, c],
  );
}
