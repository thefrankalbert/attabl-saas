'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { isTrialLapsed } from '@/lib/billing/tenant-lock';
import type { PlatformTenantRow } from '@/types/platform-admin.types';
import type { RenewalWait } from '@/services/keep-open.service';

const SUBSCRIPTION_BADGES = {
  trial: 'info',
  active: 'success',
  past_due: 'warning',
  cancelled: 'warning',
  paused: 'warning',
  frozen: 'warning',
} as const;

type KnownStatus = keyof typeof SUBSCRIPTION_BADGES;

function knownStatus(status: string | null): KnownStatus | null {
  return status !== null && status in SUBSCRIPTION_BADGES ? (status as KnownStatus) : null;
}

/** Essai termine: gele par la tache de nuit, ou pas encore mais deja bloque. */
export function isTrialOver(tn: PlatformTenantRow, now: number): boolean {
  return (
    (tn.subscription_status === 'frozen' && tn.freeze_reason === 'trial_expired') ||
    isTrialLapsed(tn, now)
  );
}

/** L'etat reel du restaurant: "Suspendu" est reserve au geste de la plateforme. */
export function TenantStatusBadge({ tn, now }: { tn: PlatformTenantRow; now: number }) {
  const t = useTranslations('admin.platform');
  if (tn.deleted_at) return <Badge variant="destructive">{t('statusDeleted')}</Badge>;
  if (tn.suspended_at) return <Badge variant="warning">{t('statusSuspended')}</Badge>;
  if (isTrialOver(tn, now)) return <Badge variant="warning">{t('statusTrialOver')}</Badge>;
  const status = knownStatus(tn.subscription_status);
  // Ferme sans gel ni date de suspension (ancienne suspension).
  if (!tn.is_active && (!status || ['trial', 'active', 'past_due'].includes(status))) {
    return <Badge variant="warning">{t('statusSuspended')}</Badge>;
  }
  if (!status) return <Badge variant="muted">{t('statusUnknown')}</Badge>;
  return (
    <Badge variant={SUBSCRIPTION_BADGES[status]}>
      {t(`manualSubscription.statuses.${status}`)}
    </Badge>
  );
}

/** Jusqu'a quand, et pourquoi le restaurant est gele. Rien si on ne sait pas. */
export function TenantDeadline({
  tn,
  now,
  wait,
}: {
  tn: PlatformTenantRow;
  now: number;
  /** Renouvellement garde ouvert en attendant son paiement. */
  wait?: RenewalWait;
}) {
  const t = useTranslations('admin.platform');
  const format = useFormatter();
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'long' });
  const parts: string[] = [];

  if (
    tn.subscription_status === 'frozen' &&
    tn.freeze_reason &&
    tn.freeze_reason !== 'trial_expired'
  ) {
    const key = `mobileMoney.freezeReasons.${tn.freeze_reason}` as Parameters<typeof t>[0];
    if (t.has(key)) parts.push(t('frozenBecause', { reason: t(key) }));
  }
  if (tn.trial_ends_at && isTrialOver(tn, now)) {
    parts.push(t('trialEndedOn', { date: day(tn.trial_ends_at) }));
  } else if (tn.trial_ends_at && tn.subscription_status === 'trial') {
    parts.push(t('trialEndsOn', { date: day(tn.trial_ends_at) }));
  } else if (tn.subscription_current_period_end && tn.subscription_status !== 'trial') {
    const end = tn.subscription_current_period_end;
    parts.push(
      t(new Date(end).getTime() < now ? 'paidPeriodEndedOn' : 'paidUntil', { date: day(end) }),
    );
    if (
      wait &&
      tn.subscription_status === 'active' &&
      Date.parse(wait.renews_period_end) === Date.parse(end) &&
      Date.parse(wait.until) > now
    ) {
      parts.push(t('keptOpenUntil', { date: day(wait.until) }));
    }
  }
  if (parts.length === 0) return null;
  return <span className="text-xs text-app-text-secondary">{parts.join(' - ')}</span>;
}
