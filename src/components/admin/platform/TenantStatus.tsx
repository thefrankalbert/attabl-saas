'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { isTrialLapsed } from '@/lib/billing/tenant-lock';
import type { PlatformTenantRow } from '@/types/platform-admin.types';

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
function isTrialOver(tn: PlatformTenantRow, now: number): boolean {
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
