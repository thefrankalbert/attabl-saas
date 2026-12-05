'use client';

import { useTranslations } from 'next-intl';
import { GRAVITES, STATUTS_RETOUR, TYPES_RETOUR } from '@/lib/validations/beta-feedback.schema';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const ALL = 'tous';

export interface Filters {
  query: string;
  kind: string;
  severity: string;
  status: string;
}

interface Props {
  filters: Filters;
  onChange: (next: Filters) => void;
}

function FilterSelect({
  value,
  onValueChange,
  label,
  values,
  labelFor,
}: {
  value: string;
  onValueChange: (v: string) => void;
  label: string;
  values: readonly string[];
  labelFor: (v: string) => string;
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
        {values.map((v) => (
          <SelectItem key={v} value={v} className="min-h-[44px]">
            {labelFor(v)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function BetaFeedbackFilters({ filters, onChange }: Props) {
  const t = useTranslations('admin.platform.betaFeedback');
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <Input
        value={filters.query}
        onChange={(e) => onChange({ ...filters, query: e.target.value })}
        placeholder={t('searchPlaceholder')}
        aria-label={t('searchPlaceholder')}
        className="min-h-[44px]"
      />
      <FilterSelect
        value={filters.kind}
        onValueChange={(kind) => onChange({ ...filters, kind })}
        label={t('filterKind')}
        values={TYPES_RETOUR}
        labelFor={(v) => t(`kinds.${v}`)}
      />
      <FilterSelect
        value={filters.severity}
        onValueChange={(severity) => onChange({ ...filters, severity })}
        label={t('filterSeverity')}
        values={GRAVITES}
        labelFor={(v) => t(`severities.${v}`)}
      />
      <FilterSelect
        value={filters.status}
        onValueChange={(status) => onChange({ ...filters, status })}
        label={t('filterStatus')}
        values={STATUTS_RETOUR}
        labelFor={(v) => t(`statuses.${v}`)}
      />
    </div>
  );
}
