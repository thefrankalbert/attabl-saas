'use client';

import { type FormEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import AdminModal from '@/components/admin/AdminModal';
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
    <AdminModal isOpen={isOpen} onClose={onClose} title={t('modalAddTablesTitle')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-2">
        {selectedZone && (
          <p className="text-sm text-app-text-secondary">
            {t('addTablesZoneLabel')}{' '}
            <span className="font-medium text-app-text">{selectedZone.name}</span>
          </p>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-2">
            <Label htmlFor="table-count" className="text-sm text-app-text">
              {t('tableCountLabel')}
            </Label>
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
          </div>
          <div className="space-y-2">
            <Label htmlFor="table-capacity" className="text-sm text-app-text">
              {t('tableCapacityLabel')}
            </Label>
            <Input
              id="table-capacity"
              type="number"
              value={tableCapacity}
              onChange={(e) =>
                onTableCapacityChange(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="w-28"
              min={1}
              max={50}
              required
            />
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label={t('tableCapacityLabel')}
            value={CAPACITY_SHORTCUTS.includes(Number(tableCapacity)) ? String(tableCapacity) : ''}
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
        {selectedZone && (
          <div className="bg-app-bg rounded-lg border border-app-border p-3 text-xs text-app-text-secondary">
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
          </div>
        )}
        <div className="flex justify-end gap-3 pt-4 border-t border-app-border">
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
        </div>
      </form>
    </AdminModal>
  );
}
