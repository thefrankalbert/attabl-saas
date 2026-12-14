'use client';

import React, { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, RotateLeft01Icon } from '@hugeicons/core-free-icons';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import {
  LIMITED_HINT_KEYS,
  PERMISSION_CATEGORIES,
  PERMISSIONS_WITH_NOTE,
  permissionLabelKey,
  posteLabelKey,
} from '@/lib/permission-catalogue-ui';
import type { PosteOverrides } from '@/lib/permissions';
import {
  POSTE_MATRIX,
  STAFF_POSTES,
  type PermissionCode,
  type Poste,
} from '@/types/permission.types';
import { posteDefault, usePermissionOverrides } from './use-permission-overrides';

// --- Props ---------------------------------------------

interface PermissionsClientProps {
  initialOverrides: PosteOverrides;
}

// --- Component ----------------------------------------

export function PermissionsClient({ initialOverrides }: PermissionsClientProps) {
  const t = useTranslations('permissions');
  const tu = useTranslations('users');
  const {
    saving,
    posteOverrides,
    getEffectiveValue,
    hasOverrides,
    handleToggle,
    handleRestoreDefaults,
  } = usePermissionOverrides(initialOverrides);

  // --- i18n Helpers -----------------------------------

  const permissionLabel = useCallback(
    (perm: PermissionCode): string => {
      return t(`perm.${permissionLabelKey(perm)}`);
    },
    [t],
  );

  const posteLabel = useCallback((poste: Poste): string => tu(posteLabelKey(poste)), [tu]);

  const categoryLabel = useCallback(
    (categoryKey: string): string => {
      return t(`category.${categoryKey}`);
    },
    [t],
  );

  // --- Render ---------------------------------------

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Header */}
      <div className="shrink-0 space-y-4">
        <AdminPageHeader title={t('title')} />
      </div>

      {/* Body - its own scroll area: the admin content frame clips overflow */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4 sm:mt-6 space-y-6">
        {/* Saving indicator */}
        {saving && (
          <div className="flex items-center gap-2 text-sm text-app-text-secondary">
            <HugeiconsIcon
              icon={Loading03Icon}
              strokeWidth={1.5}
              size={16}
              className="animate-spin motion-reduce:animate-none"
            />
            {t('saving')}
          </div>
        )}

        {/* Permissions Matrix */}
        {/* Defilement horizontal voulu sur tablette, colonne des droits epinglee. */}
        <Card className="overflow-hidden" data-defilement-voulu>
          <Table>
            {/* Sticky Header Row */}
            <TableHeader>
              <TableRow className="border-b border-app-border">
                <TableHead
                  className={`${HEAD_CLS} min-w-40 xl:min-w-[220px] sticky left-0 bg-app-card z-10`}
                >
                  {t('permissionColumn')}
                </TableHead>
                {/* Owner column (locked) */}
                <TableHead className={`${HEAD_CLS} text-center min-w-20`}>
                  <Badge variant="warning">{posteLabel('owner')}</Badge>
                </TableHead>
                {/* Editable poste columns with individual restore */}
                {STAFF_POSTES.map((poste) => (
                  <TableHead key={poste} className={`${HEAD_CLS} text-center min-w-20 xl:min-w-28`}>
                    <div className="flex flex-col items-center gap-1.5">
                      <Badge variant="muted">{posteLabel(poste)}</Badge>
                      {hasOverrides(poste) && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => handleRestoreDefaults(poste)}
                          className="inline-flex items-center gap-1 text-xs text-app-text-secondary hover:text-app-text h-auto px-1 py-0"
                        >
                          <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={1.5} size={12} />
                          {t('reset')}
                        </Button>
                      )}
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>

            {/* Body: grouped by category */}
            <TableBody>
              {PERMISSION_CATEGORIES.map((category) => {
                const rows = category.permissions.map((perm) => ({ perm }));

                return (
                  <React.Fragment key={category.key}>
                    {/* Category header row */}
                    <TableRow className="border-b border-app-border">
                      <TableCell
                        colSpan={2 + STAFF_POSTES.length}
                        className={`${CELL_CLS} bg-app-elevated`}
                      >
                        {/* The cell spans every column and scrolls with them: only the
                          label is pinned, so the group name stays readable. */}
                        <span className="sticky left-2.5 text-xs font-medium text-app-text-secondary">
                          {categoryLabel(category.key)}
                        </span>
                      </TableCell>
                    </TableRow>

                    {/* Permission rows in this category */}
                    {rows.map(({ perm }) => (
                      <TableRow
                        key={perm}
                        className={cn(
                          // Opaque colours only: the pinned label cell inherits them, and a
                          // translucent fill let the switches show through it on scroll.
                          'border-b border-app-border bg-app-card transition-colors hover:bg-app-elevated',
                        )}
                      >
                        {/* Permission label (no code column) */}
                        <TableCell
                          className={`${CELL_CLS} sticky left-0 z-10 bg-inherit text-app-text`}
                        >
                          <span className="font-medium">{permissionLabel(perm)}</span>
                          {PERMISSIONS_WITH_NOTE.includes(perm) && (
                            <p className="mt-1 text-xs font-normal text-app-text-secondary whitespace-normal">
                              {t(`note.${permissionLabelKey(perm)}`)}
                            </p>
                          )}
                        </TableCell>

                        {/* Owner cell (always on, locked) */}
                        <TableCell className={`${CELL_CLS} text-center`}>
                          <div className="flex justify-center">
                            <Checkbox
                              checked={true}
                              disabled
                              aria-label={`${permissionLabel(perm)} - ${posteLabel('owner')}`}
                            />
                          </div>
                        </TableCell>

                        {/* Editable poste cells */}
                        {STAFF_POSTES.map((poste) => {
                          const isEnabled = getEffectiveValue(poste, perm);
                          const defaultVal = posteDefault(poste, perm);
                          const isOverridden = posteOverrides[poste]?.[perm] !== undefined;
                          // Droit borne par defaut ("avec code", "QR marchand",
                          // "factures"): dit en texte tant que rien ne le regle.
                          const hintKey = LIMITED_HINT_KEYS[perm];
                          const limitedByDefault = POSTE_MATRIX[poste][perm] === 'limited';
                          const limitedHint =
                            !isOverridden && hintKey && limitedByDefault
                              ? t(`limited.${hintKey}`)
                              : null;

                          return (
                            <TableCell key={poste} className={`${CELL_CLS} text-center`}>
                              <div className="flex flex-col items-center gap-1">
                                <Checkbox
                                  checked={isEnabled}
                                  onCheckedChange={() => handleToggle(poste, perm)}
                                  aria-label={`${permissionLabel(perm)} - ${posteLabel(poste)}`}
                                />
                                {isOverridden && (
                                  <Badge
                                    // Un reglage sur une case bornee change
                                    // toujours le droit (entier, ou retire).
                                    variant={
                                      isEnabled !== defaultVal || limitedByDefault
                                        ? 'warning'
                                        : 'muted'
                                    }
                                  >
                                    {/* Borne par defaut puis retire: la case reste
                                        eteinte, le mot dit ce qui a change. */}
                                    {limitedByDefault && !isEnabled
                                      ? t('limited.removed')
                                      : t('modified')}
                                  </Badge>
                                )}
                                {limitedHint && (
                                  <span className="max-w-24 whitespace-normal text-center text-[11px] leading-tight text-app-text-muted">
                                    {limitedHint}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        </Card>

        {/* Legend */}
        <Card className="space-y-1.5 p-4 text-xs text-app-text-secondary">
          <div>
            <span className="inline-block w-3 h-3 rounded-full bg-accent align-middle mr-1.5" />={' '}
            {t('legendAllowed')}
            <span className="inline-block w-3 h-3 rounded-full bg-border-default align-middle ml-4 mr-1.5" />
            = {t('legendDenied')}
          </div>
          <div>
            <Badge variant="warning" className="mr-1.5 align-middle">
              {t('modified')}
            </Badge>
            = {t('legendModified')}
          </div>
          <p className="text-app-text-secondary">{t('autoSaveNote')}</p>
        </Card>
      </div>
    </div>
  );
}
