'use client';

import { useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ColumnDef } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { SortableHeader } from '@/components/admin/ResponsiveDataTable';
import type { BetaFeedbackRow } from '@/services/beta-feedback.service';
import { KindBadge, SeverityBadge, StatusBadge } from './BetaFeedbackBadges';

/** `onOpen` : le bouton "Ouvrir" est le chemin clavier (la ligne cliquable reste pour la souris). */
export function useBetaFeedbackColumns(
  onOpen: (id: string) => void,
): ColumnDef<BetaFeedbackRow, unknown>[] {
  const t = useTranslations('admin.platform.betaFeedback');
  const locale = useLocale();
  return useMemo(() => {
    const date = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    return [
      {
        accessorKey: 'created_at',
        header: ({ column }) => <SortableHeader column={column}>{t('colDate')}</SortableHeader>,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-app-text-secondary">
            {date.format(new Date(row.original.created_at))}
          </span>
        ),
      },
      {
        accessorKey: 'prenom',
        header: t('colName'),
        cell: ({ row }) => <span className="font-medium">{row.original.prenom}</span>,
      },
      {
        accessorKey: 'type_retour',
        header: t('colKind'),
        cell: ({ row }) => <KindBadge value={row.original.type_retour} />,
      },
      {
        accessorKey: 'gravite',
        header: t('colSeverity'),
        cell: ({ row }) => <SeverityBadge value={row.original.gravite} />,
      },
      {
        accessorKey: 'ecran',
        header: t('colScreen'),
        cell: ({ row }) => (
          <span className="text-app-text-secondary">{row.original.ecran ?? ''}</span>
        ),
      },
      {
        accessorKey: 'appareil',
        header: t('colDevice'),
        cell: ({ row }) => (
          <span className="text-app-text-secondary">{t(`devices.${row.original.appareil}`)}</span>
        ),
      },
      {
        accessorKey: 'statut',
        header: t('colStatus'),
        cell: ({ row }) => <StatusBadge value={row.original.statut} />,
      },
      {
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
      },
    ];
  }, [t, locale, onOpen]);
}
