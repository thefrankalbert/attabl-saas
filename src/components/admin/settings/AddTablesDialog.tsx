'use client';

import { type FormEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
import type { Table, Zone } from './tables.types';
import { nextTableStartNumber } from './tables.utils';

/** Choix courts de places par table, a cote du champ libre. */
const CAPACITY_SHORTCUTS = [2, 4, 6, 8];

interface AddTablesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  selectedZone: Zone | undefined;
  tables: Table[];
  tableCount: number | string;
  onTableCountChange: (value: number | string) => void;
  tableCapacity: number | string;
  onTableCapacityChange: (value: number | string) => void;
  saving: boolean;
}

export function AddTablesDialog({
  isOpen,
  onClose,
  onSubmit,
  selectedZone,
  tables,
  tableCount,
  onTableCountChange,
  tableCapacity,
  onTableCapacityChange,
  saving,
}: AddTablesDialogProps) {
  const t = useTranslations('tables');

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={t('modalAddTablesTitle')}
      description={selectedZone ? `${t('addTablesZoneLabel')} ${selectedZone.name}` : undefined}
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup>
          <Row label={t('tableCountLabel')} htmlFor="table-count">
            <Input
              id="table-count"
              type="number"
              value={tableCount}
              onChange={(e) =>
                onTableCountChange(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="w-28"
              min={1}
              max={50}
              required
            />
          </Row>
          <Field orientation="responsive">
            <FieldContent>
              <FieldLabel htmlFor="table-capacity">{t('tableCapacityLabel')}</FieldLabel>
            </FieldContent>
            <div className="flex flex-wrap items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
              <Input
                id="table-capacity"
                type="number"
                value={tableCapacity}
                onChange={(e) =>
                  onTableCapacityChange(e.target.value === '' ? '' : Number(e.target.value))
                }
                className="w-20"
                min={1}
                max={50}
                required
              />
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                aria-label={t('tableCapacityLabel')}
                value={
                  CAPACITY_SHORTCUTS.includes(Number(tableCapacity)) ? String(tableCapacity) : ''
                }
                onValueChange={(next) => {
                  if (next) onTableCapacityChange(Number(next));
                }}
                className="gap-1.5 data-[variant=outline]:shadow-none"
              >
                {CAPACITY_SHORTCUTS.map((n) => (
                  <ToggleGroupItem
                    key={n}
                    value={String(n)}
                    className="rounded-md first:rounded-md last:rounded-md data-[variant=outline]:border-l min-w-9 px-2 data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
                  >
                    {n}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </Field>
          {selectedZone && (
            <FieldDescription>
              {t('tableNamingPreview')}{' '}
              <span className="font-mono font-medium text-app-text">
                {selectedZone.prefix}-{nextTableStartNumber(tables, selectedZone.prefix)}
              </span>{' '}
              {t('tableNamingTo')}{' '}
              <span className="font-mono font-medium text-app-text">
                {selectedZone.prefix}-
                {nextTableStartNumber(tables, selectedZone.prefix) +
                  Math.max(1, Number(tableCount) || 1) -
                  1}
              </span>
            </FieldDescription>
          )}
        </FieldGroup>
        <DialogFooter className="mt-6 gap-2 sm:gap-0">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving && (
              <HugeiconsIcon
                icon={Loading03Icon}
                strokeWidth={1.5}
                size={16}
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {t('addTablesSubmit', { count: Number(tableCount) || 0 })}
          </Button>
        </DialogFooter>
      </form>
    </AdminModal>
  );
}
