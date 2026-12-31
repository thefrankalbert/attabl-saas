'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { cronRhythm } from '@/lib/cron-jobs';
import { cn } from '@/lib/utils';
import type { CronHeartbeat } from '@/services/platform-settings.service';
import { Carte, Illisible } from './espace/morceaux';

const FILET = 'border-foreground/[0.08] dark:border-foreground/[0.05]';

function statusKey(h: CronHeartbeat) {
  if (h.lastRunAt === null) return 'neverSeen';
  if (h.lastStatus === 'error') return 'lastError';
  return h.needsAttention ? 'silent' : 'running';
}

/** La preuve que les taches tournent, ou ce qui les empeche de tourner. */
export function ScheduledJobsSection({
  heartbeats,
  morningSummaryReady,
}: {
  /** Vide : lecture ratee. */
  heartbeats: CronHeartbeat[];
  /** Faux : aucune adresse, le resume du matin ne part pas. */
  morningSummaryReady: boolean;
}) {
  const t = useTranslations('admin.platform.settings');
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-app-text">{t('cronTitle')}</h2>
      <p className="text-sm text-app-text-muted">{t('cronIntro')}</p>
      {!morningSummaryReady && (
        <p className="text-sm font-medium text-status-error">{t('morningSummaryMissing')}</p>
      )}
      {heartbeats.length > 0 ? (
        <ScheduledJobs heartbeats={heartbeats} />
      ) : (
        <Carte className="p-4">
          <Illisible quoi={t('cronUnavailable')} />
        </Carte>
      )}
    </section>
  );
}

/** Une ligne par tache : ce qu'elle fait, quand, et son dernier passage. Les pannes d'abord. */
function ScheduledJobs({ heartbeats }: { heartbeats: CronHeartbeat[] }) {
  const t = useTranslations('admin.platform.settings');
  const format = useFormatter();
  const jobs = [...heartbeats].sort((a, b) => Number(b.needsAttention) - Number(a.needsAttention));
  return (
    <Carte>
      <p className="px-4 pt-3 text-right text-[13px] text-app-text-muted md:hidden">
        {t('lastRunTitle')}
      </p>
      <ul className="px-4 py-1">
        {jobs.map((h) => {
          const { every, hour } = cronRhythm(h.schedule);
          const date =
            h.lastRunAt &&
            format.dateTime(new Date(h.lastRunAt), {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'UTC',
            });
          return (
            <li
              key={h.job}
              className={cn(
                'flex items-center gap-3 border-t py-2.5 text-[13px] first:border-t-0 max-md:text-sm',
                FILET,
              )}
            >
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  h.needsAttention ? 'bg-status-error' : 'bg-status-success',
                )}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-app-text">{t(`jobs.${h.job}`)}</p>
                <p className="text-xs text-app-text-muted max-md:text-[13px]">
                  {t(`rhythm.${every}`, { hour })}
                </p>
              </div>
              <div className="shrink-0 text-right text-xs max-md:max-w-32 max-md:text-[13px]">
                <p
                  className={cn(
                    'font-medium',
                    h.needsAttention ? 'text-status-error' : 'text-status-success max-md:sr-only',
                  )}
                >
                  {t(statusKey(h))}
                </p>
                {date && (
                  <p className="text-app-text-muted tabular-nums">
                    <span className="max-md:hidden">{t('lastRun', { date })}</span>
                    <span className="md:hidden">{date}</span>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Carte>
  );
}
