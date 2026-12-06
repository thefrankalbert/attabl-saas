'use client';

import { Search01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { GRAVITES, IMPORTANCES, STATUTS_RETOUR } from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ALL, NONE, type ExperienceFilters, type IdeaFilters } from './beta-feedback-data';

const NOTES = ['5', '4', '3', '2', '1'] as const;

function FilterSelect({
  value,
  onValueChange,
  label,
  options,
}: {
  value: string;
  onValueChange: (v: string) => void;
  label: string;
  options: { value: string; label: string }[];
}) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label={label} className="min-h-[44px] w-full">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL} className="min-h-[44px]">
          {t('allOption', { label, value: t('all') })}
        </SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="min-h-[44px]">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <div className="relative">
      <HugeiconsIcon
        icon={Search01Icon}
        size={16}
        strokeWidth={1.5}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-app-text-muted"
      />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('searchPlaceholder')}
        aria-label={t('searchPlaceholder')}
        className="min-h-[44px] pl-9"
      />
    </div>
  );
}

export function ExperienceFiltersBar({
  filters,
  onChange,
}: {
  filters: ExperienceFilters;
  onChange: (next: ExperienceFilters) => void;
}) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <SearchField value={filters.query} onChange={(query) => onChange({ ...filters, query })} />
      <FilterSelect
        value={filters.note}
        onValueChange={(note) => onChange({ ...filters, note })}
        label={t('filterNote')}
        options={NOTES.map((n) => ({ value: n, label: t('noteOption', { note: n }) }))}
      />
      <FilterSelect
        value={filters.blocage}
        onValueChange={(blocage) => onChange({ ...filters, blocage })}
        label={t('filterBlocage')}
        options={[
          { value: NONE, label: t('blocageNone') },
          ...GRAVITES.map((g) => ({ value: g, label: t(`severities.${g}`) })),
        ]}
      />
      <FilterSelect
        value={filters.status}
        onValueChange={(status) => onChange({ ...filters, status })}
        label={t('filterStatus')}
        options={STATUTS_RETOUR.map((s) => ({ value: s, label: t(`statuses.${s}`) }))}
      />
    </div>
  );
}

export function IdeaFiltersBar({
  filters,
  onChange,
}: {
  filters: IdeaFilters;
  onChange: (next: IdeaFilters) => void;
}) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <SearchField value={filters.query} onChange={(query) => onChange({ ...filters, query })} />
      <FilterSelect
        value={filters.importance}
        onValueChange={(importance) => onChange({ ...filters, importance })}
        label={t('filterImportance')}
        options={IMPORTANCES.map((i) => ({ value: i, label: t(`importances.${i}`) }))}
      />
      <FilterSelect
        value={filters.status}
        onValueChange={(status) => onChange({ ...filters, status })}
        label={t('filterStatus')}
        options={STATUTS_RETOUR.map((s) => ({ value: s, label: t(`statuses.${s}`) }))}
      />
    </div>
  );
}
