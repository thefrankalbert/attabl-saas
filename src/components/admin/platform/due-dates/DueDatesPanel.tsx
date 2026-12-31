'use client';

import { useState } from 'react';
import { ArrowDown01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { aTraiter, type Client } from '../espace/client';
import { useEspace } from '../espace/contexte';
import { Carte, DISCRET } from '../espace/morceaux';
import { Counters } from './Counters';
import { DueRow } from './DueRow';
import { MorningEmail, NothingToDo, ReadFailed } from './DueStates';
import { GROUPS, groupOf, restSummary, type GroupId, type Tone } from './presentation';
import { useDueWords } from './use-due-words';

const TITLE: Record<Tone, string> = {
  red: 'text-status-error',
  orange: 'text-status-warning',
  blue: 'text-status-info',
};

export function DueDatesPanel({
  clients,
  emailReady,
}: {
  /** Ranges comme partout dans la console. `null` : une lecture a echoue. */
  clients: Client[] | null;
  emailReady: boolean;
}) {
  const { t } = useDueWords();
  const { pending, relire } = useEspace();
  const [filter, setFilter] = useState<GroupId | null>(null);
  const [open, setOpen] = useState(false);

  if (!clients) return <ReadFailed onRetry={relire} pending={pending} />;

  const byGroup: Record<GroupId, Client[]> = {
    late: [],
    today: [],
    week: [],
    prepare: [],
    rest: [],
  };
  // Resilie ou en pause : aucune echeance a suivre.
  const suivis = clients.filter((c) => c.suivi);
  for (const c of suivis) byGroup[groupOf(c.due)].push(c);
  const counts: Record<GroupId, number> = {
    late: byGroup.late.length,
    today: byGroup.today.length,
    week: byGroup.week.length,
    prepare: byGroup.prepare.length,
    rest: byGroup.rest.length,
  };
  const followed = suivis.length - counts.rest;
  const unknown = byGroup.rest.filter((c) => c.due.state === 'unknown').length;
  byGroup.rest.sort(
    (a, b) => Number(b.due.state === 'unknown') - Number(a.due.state === 'unknown'),
  );
  const urgents = aTraiter(clients).length;
  const chosen = GROUPS.find((g) => g.id === filter && counts[g.id] > 0);
  const visible = GROUPS.filter((g) => counts[g.id] > 0 && (!chosen || chosen.id === g.id));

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
            : [
                t('headline.urgent', { count: urgents }),
                // Tous a traiter : le meme nombre ne se dit pas deux fois.
                urgents < followed && t('headline.follow', { total: followed }),
              ]
                .filter(Boolean)
                .join(', ')}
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
              {t('showAll', { count: suivis.length })}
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
            <ul>
              {byGroup[g.id].map((c) => (
                <DueRow key={c.id} client={c} />
              ))}
            </ul>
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
                  {restSummary(byGroup.rest.map((c) => c.due))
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
              <ul>
                {byGroup.rest.map((c) => (
                  <DueRow key={c.id} client={c} />
                ))}
              </ul>
            </Carte>
          </CollapsibleContent>
        </Collapsible>
      )}

      {emailReady && <MorningEmail ready />}
    </div>
  );
}
