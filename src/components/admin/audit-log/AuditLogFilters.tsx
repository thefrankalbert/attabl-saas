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
import { FILTER_CHIP_CLS } from '@/components/admin/shared/FilterChips';
import { ACTIONS, ENTITY_TYPES } from './types';
import { useEntityLabel } from './useEntityLabel';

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

  const entityLabel = useEntityLabel();

  const actionLabels: Record<(typeof ACTIONS)[number], string> = {
    create: t('actionCreate'),
    update: t('actionUpdate'),
    delete: t('actionDelete'),
  };

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <div className="relative min-w-40 flex-1 md:w-64 md:flex-none">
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

      {/* Les puces passent a la ligne quand la place manque: jamais coupees. */}
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <span className="shrink-0 text-xs text-app-text-muted">{t('filterAction')}</span>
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
          className="w-fit max-w-full flex-wrap justify-start gap-1.5 data-[variant=outline]:shadow-none"
        >
          {['__all__', ...ACTIONS].map((a) => (
            <ToggleGroupItem key={a} value={a} className={FILTER_CHIP_CLS}>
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
        <SelectTrigger aria-label={t('filterEntity')} className="w-auto min-w-28 sm:w-48">
          <span className="text-app-text-muted">{t('filterEntity')}</span>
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
