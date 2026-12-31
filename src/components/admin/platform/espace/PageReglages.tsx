'use client';

import Link from 'next/link';
import { ArrowRight01Icon, Message01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ReminderRuleStats } from '@/services/reminders/reminder-stats';
import type { CronHeartbeat } from '@/services/platform-settings.service';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import { PlatformSettingsPanel } from '../PlatformSettingsPanel';
import { ReminderStatsPanel } from '../ReminderStatsPanel';
import { ScheduledJobsSection } from '../ScheduledJobs';
import type { RunAction } from '../tenant-confirms';
import { TrashList } from '../TrashList';
import { useEspace } from './contexte';
import { DISCRET, Illisible } from './morceaux';
import { useMots } from './use-mots';

/** Reglages communs, rappels, corbeille et retours de la beta. */
export function PageReglages({
  heartbeats,
  supportPhone,
  morningSummaryReady,
  reminderStats,
  corbeille,
  run,
}: {
  heartbeats: CronHeartbeat[];
  supportPhone: string;
  morningSummaryReady: boolean;
  /** `null` : lecture ratee. */
  reminderStats: ReminderRuleStats[] | null;
  /** `null` : restaurants illisibles. */
  corbeille: PlatformTenantRow[] | null;
  run: RunAction;
}) {
  const { t } = useMots();
  const { now, pending } = useEspace();
  // Les taches se lisent en dernier, sauf quand l'une d'elles est en panne ou illisible.
  const panne =
    !morningSummaryReady || heartbeats.length === 0 || heartbeats.some((h) => h.needsAttention);
  const taches = (
    <ScheduledJobsSection heartbeats={heartbeats} morningSummaryReady={morningSummaryReady} />
  );
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-4 md:p-5">
      {panne && taches}
      <PlatformSettingsPanel supportPhone={supportPhone} />
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-app-text">{t('reglage.rappels')}</h2>
        {reminderStats ? (
          <ReminderStatsPanel stats={reminderStats} />
        ) : (
          <Illisible quoi={t('illisible.rappels')} />
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-app-text">{t('compte.retours')}</h2>
        <Button asChild variant="ghost" className={cn(DISCRET, 'h-11 w-fit gap-2 max-sm:w-full')}>
          <Link href="/admin/platform/retours-beta">
            <HugeiconsIcon icon={Message01Icon} className="text-app-text-muted" aria-hidden />
            {t('reglage.retours')}
            <HugeiconsIcon icon={ArrowRight01Icon} className="text-app-text-muted" aria-hidden />
          </Link>
        </Button>
      </section>
      {corbeille ? (
        <TrashList tenants={corbeille} now={now} isPending={pending} run={run} />
      ) : (
        <Illisible quoi={t('illisible.clients')} />
      )}
      {!panne && taches}
    </div>
  );
}
