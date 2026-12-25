'use client';

import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, RotateLeft01Icon } from '@hugeicons/core-free-icons';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { createMediaStore } from '@/contexts/DeviceContext';
import { MEDIA_QUERIES } from '@/lib/layout/breakpoints';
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
  type StaffPoste,
} from '@/types/permission.types';
import { posteDefault, usePermissionOverrides } from './use-permission-overrides';

// Sous lg, onze colonnes ne tiennent pas: on regle un poste a la fois.
const belowLgStore = createMediaStore(MEDIA_QUERIES.belowLg);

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

  const belowLg = useSyncExternalStore(
    belowLgStore.subscribe,
    belowLgStore.getSnapshot,
    belowLgStore.getServerSnapshot,
  );
  const [mobilePoste, setMobilePoste] = useState<StaffPoste>(STAFF_POSTES[0]);
  // Degrade a droite tant que des postes restent caches.
  const [hasMore, setHasMore] = useState(false);
  const measure = useCallback((el: HTMLElement | null) => {
    if (el) setHasMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
  }, []);
  const viewportRef = useCallback(
    (root: HTMLDivElement | null) => {
      const viewport = root?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
      if (!viewport) return;
      const observer = new ResizeObserver(() => measure(viewport));
      observer.observe(viewport);
      return () => observer.disconnect();
    },
    [measure],
  );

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

  // Droit borne par defaut ("avec code", "QR marchand", "factures"): dit en
  // texte tant que rien ne le regle.
  const cellState = (poste: StaffPoste, perm: PermissionCode) => {
    const isEnabled = getEffectiveValue(poste, perm);
    const isOverridden = posteOverrides[poste]?.[perm] !== undefined;
    const hintKey = LIMITED_HINT_KEYS[perm];
    const limitedByDefault = POSTE_MATRIX[poste][perm] === 'limited';
    return {
      isEnabled,
      isOverridden,
      limitedHint: !isOverridden && hintKey && limitedByDefault ? t(`limited.${hintKey}`) : null,
      // Un reglage sur une case bornee change toujours le droit (entier, ou retire).
      badgeVariant:
        isEnabled !== posteDefault(poste, perm) || limitedByDefault
          ? ('warning' as const)
          : ('muted' as const),
      // Borne par defaut puis retire: la case reste eteinte, le mot dit ce qui a change.
      badgeLabel: limitedByDefault && !isEnabled ? t('limited.removed') : t('modified'),
    };
  };

  const resetButton = (poste: StaffPoste) =>
    hasOverrides(poste) && (
      <Button
        type="button"
        variant="ghost"
        onClick={() => handleRestoreDefaults(poste)}
        className="inline-flex items-center gap-1 text-xs text-app-text-secondary hover:text-app-text h-auto px-1 py-0"
      >
        <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={1.5} size={12} />
        {t('reset')}
      </Button>
    );

  // The legend shows the control the screen actually uses.
  const LegendControl = belowLg ? Switch : Checkbox;

  // --- Render ---------------------------------------

  return (
    <div className="flex flex-1 flex-col">
      {/* Header */}
      <div className="shrink-0 space-y-4">
        <AdminPageHeader title={t('title')} />
      </div>

      <div className="mt-4 sm:mt-6 space-y-6">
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

        {belowLg ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Select value={mobilePoste} onValueChange={(v) => setMobilePoste(v as StaffPoste)}>
                <SelectTrigger aria-label={tu('postesLabel')} className="h-11 w-full sm:w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAFF_POSTES.map((poste) => (
                    <SelectItem key={poste} value={poste}>
                      {posteLabel(poste)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {resetButton(mobilePoste)}
            </div>
            {PERMISSION_CATEGORIES.map((category) => (
              <Card key={category.key} className="overflow-hidden">
                <h2 className="bg-app-elevated px-4 py-2 text-xs font-medium text-app-text-secondary">
                  {categoryLabel(category.key)}
                </h2>
                {category.permissions.map((perm) => {
                  const cell = cellState(mobilePoste, perm);
                  return (
                    <div
                      key={perm}
                      className="flex items-start justify-between gap-3 border-t border-app-border px-4 py-3"
                    >
                      <div className="min-w-0 text-sm">
                        <p className="font-medium text-app-text">{permissionLabel(perm)}</p>
                        {PERMISSIONS_WITH_NOTE.includes(perm) && (
                          <p className="mt-1 text-xs text-app-text-secondary">
                            {t(`note.${permissionLabelKey(perm)}`)}
                          </p>
                        )}
                        {cell.limitedHint && (
                          <p className="mt-1 text-xs text-app-text-muted">{cell.limitedHint}</p>
                        )}
                        {cell.isOverridden && (
                          <Badge variant={cell.badgeVariant} className="mt-1">
                            {cell.badgeLabel}
                          </Badge>
                        )}
                      </div>
                      <Switch
                        checked={cell.isEnabled}
                        onCheckedChange={() => handleToggle(mobilePoste, perm)}
                        aria-label={`${permissionLabel(perm)} - ${posteLabel(mobilePoste)}`}
                      />
                    </div>
                  );
                })}
              </Card>
            ))}
          </div>
        ) : (
          <Card ref={viewportRef} className="relative overflow-hidden">
            {/* overflow-visible sur le cadre de Table: c'est ScrollArea qui defile
                (barre visible), et la colonne des droits reste epinglee. */}
            <ScrollArea
              type="auto"
              className="[&_div.overflow-auto]:overflow-visible"
              onScrollCapture={(e) => measure(e.target as HTMLElement)}
            >
              <Table>
                {/* Sticky Header Row */}
                <TableHeader>
                  <TableRow className="border-b border-app-border">
                    <TableHead
                      className={`${HEAD_CLS} min-w-[180px] md:min-w-[220px] sticky left-0 bg-app-card z-10`}
                    >
                      {t('permissionColumn')}
                    </TableHead>
                    {/* Owner column (locked) */}
                    <TableHead className={`${HEAD_CLS} text-center min-w-[100px]`}>
                      <Badge variant="warning">{posteLabel('owner')}</Badge>
                    </TableHead>
                    {/* Editable poste columns with individual restore */}
                    {STAFF_POSTES.map((poste) => (
                      <TableHead
                        key={poste}
                        className={`${HEAD_CLS} text-center min-w-20 md:min-w-28`}
                      >
                        <div className="flex flex-col items-center gap-1.5">
                          <Badge variant="muted">{posteLabel(poste)}</Badge>
                          {resetButton(poste)}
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
                              const cell = cellState(poste, perm);

                              return (
                                <TableCell key={poste} className={`${CELL_CLS} text-center`}>
                                  <div className="flex flex-col items-center gap-1">
                                    <Checkbox
                                      checked={cell.isEnabled}
                                      onCheckedChange={() => handleToggle(poste, perm)}
                                      aria-label={`${permissionLabel(perm)} - ${posteLabel(poste)}`}
                                    />
                                    {cell.isOverridden && (
                                      <Badge variant={cell.badgeVariant}>{cell.badgeLabel}</Badge>
                                    )}
                                    {cell.limitedHint && (
                                      <span className="max-w-24 whitespace-normal text-center text-[11px] leading-tight text-app-text-muted">
                                        {cell.limitedHint}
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
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
            {hasMore && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-app-card to-transparent"
              />
            )}
          </Card>
        )}

        {/* Legend */}
        <Card className="space-y-1.5 p-4 text-xs text-app-text-secondary">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {[true, false].map((on) => (
              <span key={String(on)} className="flex items-center gap-1.5">
                <LegendControl
                  checked={on}
                  aria-hidden
                  tabIndex={-1}
                  className="pointer-events-none"
                />
                = {t(on ? 'legendAllowed' : 'legendDenied')}
              </span>
            ))}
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
