'use client';

import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { PLAN_NAMES } from '@/lib/plans/features';
import type { SubscriptionPlan, BillingInterval } from '@/types/billing';
import { planBilledTotal, SELF_SERVICE_PLANS, type SelfServicePlan } from './pricing-format';

function statusBadgeVariant(status: string): BadgeProps['variant'] {
  switch (status) {
    case 'active':
      return 'success';
    case 'trial':
      return 'info';
    case 'past_due':
      return 'warning';
    case 'cancelled':
    case 'frozen':
      return 'destructive';
    default:
      return 'muted';
  }
}

interface CurrentPlanPanelProps {
  plan: SubscriptionPlan;
  status: string;
  periodEnd: string | null;
  /** Jours d'essai restants (null hors essai). */
  trialDaysLeft?: number | null;
  billingInterval: BillingInterval;
  hasSubscription: boolean;
  /** Le portail Stripe (carte, factures) n'est ouvert qu'a celui qui paie. */
  canOpenPortal: boolean;
  isBillingLoading: boolean;
  onManageBilling: () => void;
}

/**
 * Resume de la formule, en texte seul: nom, statut, et une ligne qui dit ce
 * qui va se passer (fin d'essai, prochain paiement). Le prorata est explique
 * ici, une fois, plutot que dans un message apres coup.
 */
export function CurrentPlanPanel({
  plan,
  status,
  periodEnd,
  trialDaysLeft = null,
  billingInterval,
  hasSubscription,
  canOpenPortal,
  isBillingLoading,
  onManageBilling,
}: CurrentPlanPanelProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const timeZone = useTimeZone();

  const statusLabel = (() => {
    switch (status) {
      case 'active':
        return t('subscription.statusActive');
      case 'trial':
        return t('subscription.statusTrial');
      case 'past_due':
        return t('subscription.statusPastDue');
      case 'cancelled':
        return t('subscription.statusCancelled');
      case 'frozen':
        return t('subscription.statusFrozen');
      default:
        return status;
    }
  })();

  const date = periodEnd
    ? new Date(periodEnd).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone,
      })
    : null;

  const isSelfService = (SELF_SERVICE_PLANS as string[]).includes(plan);
  const amount =
    hasSubscription && isSelfService
      ? `${planBilledTotal(plan as SelfServicePlan, billingInterval).toLocaleString(locale)} ${
          billingInterval === 'yearly' ? t('subscription.perYear') : t('subscription.perMonth')
        }`
      : null;

  const line = (() => {
    if (!date) return null;
    if (status === 'trial') return t('subscription.trialLine', { date });
    if (amount) return t('subscription.nextPaymentLine', { amount, date });
    return t('subscription.renewalLine', { date });
  })();

  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-app-text-muted">{t('subscription.yourPlan')}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold tracking-tight text-app-text">
                {PLAN_NAMES[plan] || plan}
              </h2>
              <Badge variant={statusBadgeVariant(status)}>{statusLabel}</Badge>
            </div>
            {line && <p className="mt-2 text-sm text-app-text-secondary">{line}</p>}
            {trialDaysLeft !== null && (
              <p className="mt-1 text-sm font-medium text-status-warning">
                {t('subscription.trialDaysLeft', { count: trialDaysLeft })}
              </p>
            )}
            {status === 'trial' && (
              <p className="mt-1 text-sm text-app-text-secondary">
                {t('subscription.trialCardNotice')}
              </p>
            )}
          </div>

          {hasSubscription && canOpenPortal && (
            <Button
              variant="outline"
              size="sm"
              onClick={onManageBilling}
              disabled={isBillingLoading}
              className="shrink-0"
            >
              {isBillingLoading && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                />
              )}
              {t('subscription.manageBilling')}
            </Button>
          )}
        </div>

        {hasSubscription && (
          <p className="mt-4 border-t border-app-border pt-3 text-xs leading-relaxed text-app-text-muted">
            {t('subscription.prorataNote')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
