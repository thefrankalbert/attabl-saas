'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { actionUnsuspendTenant } from '@/app/actions/platform-admin';
import { keepOpenRefusal } from '@/lib/billing/keep-open';
import { isSubscriptionUsable } from '@/lib/plans/features';
import type { RenewalWait } from '@/services/keep-open.service';
import type { SubscriptionStatus } from '@/types/billing';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import type { ConfirmActionState } from './ConfirmActionDialog';
import { tenantConfirms, type RunAction } from './tenant-confirms';
import { isTrialOver, TenantDeadline, TenantStatusBadge } from './TenantStatus';
import { TenantUsers } from './TenantUsers';

/** Onglet Restaurants : une carte par restaurant, avec ses gestes et ses comptes. */
export function TenantList({
  tenants,
  usersByTenant,
  expanded,
  onExpand,
  now,
  isPending,
  renewalWaits,
  pendingActivations,
  run,
  onConfirm: setConfirm,
  onKeepOpen,
  onSubscription,
  onResend,
  onImpersonate,
}: {
  tenants: PlatformTenantRow[];
  /** `null` : les comptes n'ont pas pu etre lus. */
  usersByTenant: Map<string, PlatformUserRow[]> | null;
  expanded: string | null;
  onExpand: (id: string | null) => void;
  now: number;
  isPending: boolean;
  renewalWaits: Record<string, RenewalWait>;
  pendingActivations: Record<string, string>;
  run: RunAction;
  onConfirm: (state: ConfirmActionState) => void;
  onKeepOpen: (tn: PlatformTenantRow) => void;
  onSubscription: (tn: PlatformTenantRow) => void;
  onResend: (tn: PlatformTenantRow) => void;
  onImpersonate: (tenantId: string) => void;
}) {
  const t = useTranslations('admin.platform');
  const format = useFormatter();
  const confirms = tenantConfirms(t, run);

  return (
    <>
      <ul className="flex flex-col gap-3">
        {tenants.map((tn) => {
          const tenantUsers = usersByTenant?.get(tn.id) ?? [];
          const isOpen = expanded === tn.id;
          const usable = isSubscriptionUsable(tn.subscription_status as SubscriptionStatus);
          const canKeepOpen = keepOpenRefusal(tn, now) === null;
          // Restaurant arrete faute d'abonnement: les gestes qui le
          // rouvrent passent devant, en plein.
          const needsPayment = !usable || isTrialOver(tn, now);
          return (
            <li key={tn.id} className="rounded-xl border border-app-border bg-app-elevated p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words font-medium">{tn.name}</span>
                    <span className="shrink-0">
                      <TenantStatusBadge tn={tn} now={now} />
                    </span>
                    {pendingActivations[tn.id] && (
                      <Badge variant="warning" className="shrink-0">
                        {t('createClient.pendingBadge')}
                      </Badge>
                    )}
                  </div>
                  {pendingActivations[tn.id] && (
                    <span className="text-xs text-app-text-secondary">
                      {t('createClient.lastLinkSent', {
                        date: format.dateTime(new Date(pendingActivations[tn.id]), {
                          dateStyle: 'short',
                        }),
                      })}
                    </span>
                  )}
                  <span className="break-all text-xs text-app-text-secondary">
                    {tn.slug} - {tn.subscription_plan ?? '-'}
                    {tn.custom_domain ? ` - ${tn.custom_domain}` : ''}
                  </span>
                  <TenantDeadline tn={tn} now={now} wait={renewalWaits[tn.id]} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {canKeepOpen && (
                    <Button
                      variant={needsPayment ? 'default' : 'outline'}
                      size="sm"
                      className="h-auto min-h-[44px] whitespace-normal"
                      disabled={isPending}
                      onClick={() => onKeepOpen(tn)}
                    >
                      {t('keepOpen.action')}
                    </Button>
                  )}
                  <Button
                    variant={needsPayment && !canKeepOpen ? 'default' : 'outline'}
                    size="sm"
                    className="min-h-[44px]"
                    disabled={isPending}
                    onClick={() => onSubscription(tn)}
                  >
                    {t('manualSubscription.action')}
                  </Button>
                  {pendingActivations[tn.id] && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={isPending}
                      onClick={() => onResend(tn)}
                    >
                      {t('createClient.resend')}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-[44px]"
                    disabled={isPending}
                    onClick={() => setConfirm(confirms.domain(tn))}
                  >
                    {t('actionDomain')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-[44px]"
                    disabled={isPending}
                    onClick={() => onImpersonate(tn.id)}
                  >
                    {t('actionImpersonate')}
                  </Button>
                  {tn.is_active ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-[44px]"
                      disabled={isPending}
                      onClick={() => setConfirm(confirms.suspend(tn))}
                    >
                      {t('actionSuspend')}
                    </Button>
                  ) : (
                    // Gele, resilie ou en pause sans suspension: rien a lever.
                    (usable || tn.suspended_at) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-[44px]"
                        disabled={isPending}
                        onClick={() => run(() => actionUnsuspendTenant(tn.id))}
                      >
                        {t(usable ? 'actionUnsuspend' : 'actionLiftSuspension')}
                      </Button>
                    )
                  )}
                  <Button
                    variant="destructive"
                    size="sm"
                    className="min-h-[44px] bg-status-error-solid hover:bg-status-error-solid/90"
                    disabled={isPending}
                    onClick={() => setConfirm(confirms.remove(tn))}
                  >
                    {t('actionDelete')}
                  </Button>
                  {usersByTenant && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-[44px]"
                      onClick={() => onExpand(isOpen ? null : tn.id)}
                    >
                      {t('manageUsers')} ({tenantUsers.length})
                    </Button>
                  )}
                </div>
              </div>

              {isOpen && (
                <TenantUsers
                  users={tenantUsers}
                  isPending={isPending}
                  run={run}
                  onConfirm={setConfirm}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
