'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  Delete02Icon,
  GridTableIcon,
  Location01Icon,
  PencilEdit01Icon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table as TableRoot,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { Table, Zone } from './tables.types';
import { isEnterToSubmit } from '@/lib/utils/enter-key';
import { MAX_TABLE_CAPACITY } from '@/lib/validations/table-config.schema';

/** Toute capacite de 1 au plafond serveur s'affiche (une table a 9 places restait vide). */
const TABLE_CAPACITY_OPTIONS = Array.from({ length: MAX_TABLE_CAPACITY }, (_, i) => i + 1);

interface TableGridProps {
  selectedZone: Zone | undefined;
  tablesLoading: boolean;
  tables: Table[];
  editingTableId: string | null;
  editingDisplayName: string;
  onAddTables: () => void;
  onDeleteTable: (table: Table) => void;
  onEditingDisplayNameChange: (value: string) => void;
  onSaveTableName: (tableId: string) => void;
  onCancelEditTable: () => void;
  onStartEditTable: (table: Table) => void;
  onUpdateCapacity: (table: Table, newCapacity: number) => void;
  onToggleActive: (table: Table) => void;
  onCreateZone: () => void;
}

export function TableGrid({
  selectedZone,
  tablesLoading,
  tables,
  editingTableId,
  editingDisplayName,
  onAddTables,
  onDeleteTable,
  onEditingDisplayNameChange,
  onSaveTableName,
  onCancelEditTable,
  onStartEditTable,
  onUpdateCapacity,
  onToggleActive,
  onCreateZone,
}: TableGridProps) {
  const t = useTranslations('tables');
  const tc = useTranslations('common');

  return (
    <div className="min-w-0 flex-1">
      {selectedZone ? (
        <SectionCard
          icon={GridTableIcon}
          title={selectedZone.name}
          headingLevel="h2"
          action={
            <>
              <Badge variant="outline" className="font-mono">
                {selectedZone.prefix}
              </Badge>
              <Button size="sm" onClick={onAddTables}>
                <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
                {t('addTables')}
              </Button>
            </>
          }
          contentClassName="px-0 pb-2"
        >
          {tablesLoading ? (
            <div className="space-y-2 px-6">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : tables.length > 0 ? (
            <TableRoot>
              <TableHeader>
                <TableRow>
                  <TableHead className={cn(HEAD_CLS, 'hidden sm:table-cell')}>
                    {t('colNumber')}
                  </TableHead>
                  <TableHead className={HEAD_CLS}>{t('colName')}</TableHead>
                  <TableHead className={HEAD_CLS}>{t('colCapacity')}</TableHead>
                  <TableHead className={HEAD_CLS}>{t('colStatus')}</TableHead>
                  <TableHead className={HEAD_CLS}>
                    <span className="sr-only">{tc('actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tables.map((table) => (
                  <TableRow key={table.id} className={cn(!table.is_active && 'opacity-60')}>
                    <TableCell className={cn(CELL_CLS, 'hidden sm:table-cell')}>
                      <Badge variant="outline" className="font-mono">
                        {table.table_number}
                      </Badge>
                    </TableCell>
                    <TableCell className={CELL_CLS}>
                      {editingTableId === table.id ? (
                        <div className="flex items-center gap-1">
                          <Input
                            value={editingDisplayName}
                            onChange={(e) => onEditingDisplayNameChange(e.target.value)}
                            className="h-8 w-40"
                            aria-label={t('colName')}
                            onKeyDown={(e) => {
                              if (isEnterToSubmit(e)) onSaveTableName(table.id);
                              if (e.key === 'Escape') onCancelEditTable();
                            }}
                            autoFocus
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tc('confirm')}
                            onClick={() => onSaveTableName(table.id)}
                            className="size-8 text-status-success"
                          >
                            <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} size={16} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={tc('cancel')}
                            onClick={() => onCancelEditTable()}
                            className="size-8 text-app-text-muted"
                          >
                            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} size={16} />
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto px-0 py-0 text-[13px] font-medium text-app-text hover:bg-transparent hover:text-app-text-secondary"
                          aria-label={t('renameTable', {
                            name: table.display_name || table.table_number,
                          })}
                          onClick={() => onStartEditTable(table)}
                        >
                          {table.display_name}
                          <HugeiconsIcon
                            icon={PencilEdit01Icon}
                            strokeWidth={1.5}
                            size={12}
                            className="text-app-text-muted"
                          />
                        </Button>
                      )}
                    </TableCell>
                    <TableCell className={CELL_CLS}>
                      <Select
                        value={String(table.capacity)}
                        onValueChange={(val) => onUpdateCapacity(table, parseInt(val, 10))}
                      >
                        <SelectTrigger
                          aria-label={`${t('capacity')} ${table.display_name || table.table_number}`}
                          className="h-8 w-16 px-2 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TABLE_CAPACITY_OPTIONS.map((n) => (
                            <SelectItem key={n} value={String(n)}>
                              {n}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className={CELL_CLS}>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={table.is_active}
                          onCheckedChange={() => onToggleActive(table)}
                          aria-label={t('activeSwitchLabel', {
                            name: table.display_name || table.table_number,
                          })}
                        />
                        <Badge
                          variant={table.is_active ? 'success' : 'muted'}
                          className="hidden sm:inline-flex"
                        >
                          {table.is_active ? t('active') : t('inactive')}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className={`${CELL_CLS} text-right`}>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tc('delete')}
                        onClick={() => onDeleteTable(table)}
                        title={tc('delete')}
                        className="size-8 text-app-text-muted hover:text-status-error"
                      >
                        <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} size={16} />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </TableRoot>
          ) : (
            <div className="px-6">
              <AdminEmptyState
                icon={GridTableIcon}
                title={t('noTableTitle')}
                description={t('noTableDesc')}
                action={
                  <Button size="sm" onClick={onAddTables}>
                    <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
                    {t('addTablesAction')}
                  </Button>
                }
              />
            </div>
          )}
        </SectionCard>
      ) : (
        <AdminEmptyState
          icon={Location01Icon}
          title={t('noZoneTitle')}
          description={t('noZoneDesc')}
          action={
            <Button size="sm" onClick={onCreateZone}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} size={16} />
              {t('createZone')}
            </Button>
          }
        />
      )}
    </div>
  );
}
