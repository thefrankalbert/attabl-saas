'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Search01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ACTIONS, ENTITY_TYPES } from './types';

interface AuditLogFiltersProps {
  filterAction: string;
  filterEntity: string;
  searchEmail: string;
  setFilterAction: Dispatch<SetStateAction<string>>;
  setFilterEntity: Dispatch<SetStateAction<string>>;
  setSearchEmail: Dispatch<SetStateAction<string>>;
  setPage: Dispatch<SetStateAction<number>>;
  onReset: () => void;
}

export default function AuditLogFilters({
  filterAction,
  filterEntity,
  searchEmail,
  setFilterAction,
  setFilterEntity,
  setSearchEmail,
  setPage,
  onReset,
}: AuditLogFiltersProps) {
  const t = useTranslations('auditLog');
  const tc = useTranslations('common');

  const entityLabel = (type: string) => {
    const key = `entity_${type}` as Parameters<typeof t>[0];
    try {
      return t(key);
    } catch {
      return type;
    }
  };

  const actionLabels: Record<(typeof ACTIONS)[number], string> = {
    create: t('actionCreate'),
    update: t('actionUpdate'),
    delete: t('actionDelete'),
  };

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div className="relative w-full md:w-auto md:min-w-48 md:max-w-xs shrink-0">
        <HugeiconsIcon
          icon={Search01Icon}
          size={16}
          strokeWidth={1.5}
          className="absolute left-2.5 top-2.5 text-app-text-muted"
        />
        <Input
          value={searchEmail}
          onChange={(e) => {
            setSearchEmail(e.target.value);
            setPage(0);
          }}
          placeholder={t('searchPlaceholder')}
          aria-label={t('filterUser')}
          className="pl-9"
        />
      </div>

      <div className="min-w-0 overflow-x-auto scrollbar-hide">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filterAction || '__all__'}
          // Radix renvoie '' quand on reclique la puce active: retour a "Toutes".
          onValueChange={(val) => {
            setFilterAction(!val || val === '__all__' ? '' : val);
            setPage(0);
          }}
          aria-label={t('filterByAction')}
          className="w-max"
        >
          {['__all__', ...ACTIONS].map((a) => (
            <ToggleGroupItem
              key={a}
              value={a}
              className="flex-none border-app-border px-3 text-[13px] hover:bg-app-hover hover:text-app-text data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
            >
              {a === '__all__' ? tc('all') : actionLabels[a as (typeof ACTIONS)[number]]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <Select
        value={filterEntity || '__all__'}
        onValueChange={(val) => {
          setFilterEntity(val === '__all__' ? '' : val);
          setPage(0);
        }}
      >
        <SelectTrigger aria-label={t('filterEntity')} className="w-full sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__all__">{tc('all')}</SelectItem>
          {ENTITY_TYPES.map((e) => (
            <SelectItem key={e} value={e}>
              {entityLabel(e)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {(filterAction || filterEntity || searchEmail) && (
        <Button variant="ghost" size="sm" onClick={onReset} className="shrink-0">
          {t('clearFilters')}
        </Button>
      )}
    </div>
  );
}
