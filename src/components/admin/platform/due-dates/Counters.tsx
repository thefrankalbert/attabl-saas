'use client';

import { useTranslations } from 'next-intl';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { GROUPS, type GroupId, type Tone } from './presentation';

const NUMBER: Record<Tone, string> = {
  red: 'text-status-error',
  orange: 'text-status-warning',
  blue: 'text-status-info',
  green: 'text-status-success',
  gray: 'text-app-text-secondary',
};

/** Combien par urgence. Toucher une case ne garde que celle-la ; "Tout voir" (panneau) rend tout. */
export function Counters({
  counts,
  filter,
  onFilter,
}: {
  counts: Record<GroupId, number>;
  filter: GroupId | null;
  onFilter: (group: GroupId | null) => void;
}) {
  const t = useTranslations('admin.platform.dueDates');
  return (
    <ToggleGroup
      type="single"
      value={filter ?? ''}
      onValueChange={(v) => onFilter((v || null) as GroupId | null)}
      aria-label={t('filterLabel')}
      className="w-full items-stretch gap-0 overflow-hidden rounded-xl border border-foreground/[0.09] bg-app-card shadow-[0_1px_2px_0_rgb(16_24_40/0.05)] dark:border-foreground/[0.07] dark:bg-foreground/[0.03] dark:shadow-none"
    >
      {GROUPS.map((g) => (
        <ToggleGroupItem
          key={g.id}
          value={g.id}
          disabled={counts[g.id] === 0}
          aria-label={`${t(`groups.${g.id}.title`)} : ${counts[g.id]}`}
          className="h-auto min-w-0 flex-1 flex-col gap-1 rounded-none border-l border-foreground/[0.08] px-1 py-2.5 text-app-text first:rounded-l-xl first:border-l-0 last:rounded-r-xl hover:bg-foreground/[0.04] hover:text-app-text focus-visible:ring-inset data-[state=on]:bg-foreground/[0.07] data-[state=on]:font-semibold data-[state=on]:text-app-text md:py-3.5"
        >
          <span
            className={cn(
              'text-2xl leading-none font-semibold tabular-nums',
              counts[g.id] > 0 ? NUMBER[g.tone] : 'text-app-text-muted',
            )}
          >
            {counts[g.id]}
          </span>
          <span className="text-xs max-[359px]:text-wrap sm:hidden">
            {t(`groups.${g.id}.short`)}
          </span>
          <span className="hidden text-[13px] sm:inline">{t(`groups.${g.id}.title`)}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
