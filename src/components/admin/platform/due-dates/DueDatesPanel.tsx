'use client';

import { Fragment, useState } from 'react';
import { ArrowDown01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ItemGroup, ItemSeparator } from '@/components/ui/item';
import type { DueDate } from '@/lib/billing/due-dates';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { cn } from '@/lib/utils';
import { Carte, DISCRET } from '../espace/morceaux';
import { Counters } from './Counters';
import { DueRow } from './DueRow';
import { MorningEmail, NothingToDo, ReadFailed } from './DueStates';
import { GROUPS, groupOf, restSummary, type GroupId, type Tone } from './presentation';
import type { DueGesture } from './RowMenu';
import { useDueWords } from './use-due-words';

const TITLE: Record<Tone, string> = {
  red: 'text-status-error',
  orange: 'text-status-warning',
  blue: 'text-status-info',
  green: 'text-status-success',
  gray: 'text-app-text',
};

export function DueDatesPanel({
  dues,
  tenants,
  renderedAt,
  emailReady,
  pending,
  onGesture,
  onRetry,
}: {
  /** `null` : la lecture a echoue. */
  dues: DueDate[] | null;
  tenants: PlatformTenantRow[];
  renderedAt: string;
  emailReady: boolean;
  pending: boolean;
  onGesture: (due: DueDate, gesture: DueGesture) => void;
  onRetry: () => void;
}) {
  const { t } = useDueWords();
  const [filter, setFilter] = useState<GroupId | null>(null);
  const [open, setOpen] = useState(false);

  if (!dues) return <ReadFailed onRetry={onRetry} pending={pending} />;

  const now = Date.parse(renderedAt);
  const byGroup: Record<GroupId, DueDate[]> = {
    late: [],
    today: [],
    week: [],
    prepare: [],
    rest: [],
  };
  // L'ordre d'arrivee est celui de compareDueDates (service) : on ne retrie pas.
  for (const d of dues) byGroup[groupOf(d)].push(d);
  const counts: Record<GroupId, number> = {
    late: byGroup.late.length,
    today: byGroup.today.length,
    week: byGroup.week.length,
    prepare: byGroup.prepare.length,
    rest: byGroup.rest.length,
  };
  const followed = dues.length - counts.rest;
  const unknown = byGroup.rest.filter((d) => d.state === 'unknown').length;
  byGroup.rest.sort((a, b) => Number(b.state === 'unknown') - Number(a.state === 'unknown'));
  const chosen = GROUPS.find((g) => g.id === filter && counts[g.id] > 0);
  const visible = GROUPS.filter((g) => counts[g.id] > 0 && (!chosen || chosen.id === g.id));
  const urgent = byGroup.late.concat(byGroup.today);
  const row = (d: DueDate, i: number) => (
    <Fragment key={d.id}>
      {i > 0 && <ItemSeparator />}
      <DueRow
        due={d}
        tenant={tenants.find((x) => x.id === d.id)}
        now={now}
        rank={Math.max(0, urgent.indexOf(d))}
        disabled={pending}
        onGesture={onGesture}
      />
    </Fragment>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <h2 className="text-xl font-semibold tracking-tight text-balance">
        {chosen
          ? t('headline.group', {
              title: t(`groups.${chosen.id}.title`),
              count: counts[chosen.id],
            })
          : followed === 0
            ? t('headline.none')
            : t('headline.follow', { total: followed, urgent: urgent.length })}
      </h2>

      {!emailReady && <MorningEmail ready={false} />}

      {followed === 0 ? (
        <NothingToDo unknown={unknown} />
      ) : (
        <div className="space-y-3">
          <Counters counts={counts} filter={chosen?.id ?? null} onFilter={setFilter} />
          {chosen && (
            <Button
              variant="ghost"
              className={cn(DISCRET, 'h-11 w-full gap-1.5 sm:w-auto lg:h-9 lg:text-[13px]')}
              onClick={() => setFilter(null)}
            >
              <HugeiconsIcon icon={Cancel01Icon} className="text-app-text-muted" />
              {t('showAll', { count: dues.length })}
            </Button>
          )}
        </div>
      )}

      {visible.map((g) => (
        <section key={g.id} aria-labelledby={`group-${g.id}`} className="space-y-3">
          <div>
            <h3
              id={`group-${g.id}`}
              className={cn('text-sm font-semibold max-md:text-base', TITLE[g.tone])}
            >
              {t(`groups.${g.id}.title`)} <span className="tabular-nums">({counts[g.id]})</span>
            </h3>
            <p className="text-[13px] text-app-text-secondary max-md:text-sm">
              {t(`groups.${g.id}.help`)}
            </p>
          </div>
          <Carte>
            <ItemGroup>{byGroup[g.id].map(row)}</ItemGroup>
          </Carte>
        </section>
      ))}

      {!chosen && counts.rest > 0 && (
        <Collapsible open={open} onOpenChange={setOpen} className="space-y-3">
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className={cn(
                DISCRET,
                'h-auto min-h-14 w-full justify-between gap-3 rounded-xl px-4 py-3 text-left whitespace-normal',
              )}
            >
              <span>
                <span className="block text-sm font-semibold text-app-text">
                  {t('others', { count: counts.rest })}
                </span>
                <span className="block text-[13px] font-normal text-app-text-secondary">
                  {restSummary(byGroup.rest)
                    .map(([state, count]) => t(`summary.${state}`, { count }))
                    .join(', ')}
                </span>
              </span>
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                className={cn(
                  'text-app-text-muted transition-transform duration-200 motion-reduce:transition-none',
                  open && 'rotate-180',
                )}
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Carte>
              <ItemGroup>{byGroup.rest.map(row)}</ItemGroup>
            </Carte>
          </CollapsibleContent>
        </Collapsible>
      )}

      {emailReady && <MorningEmail ready />}
    </div>
  );
}
