'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { CreateClientDialog } from './CreateClientDialog';
import { useActivationResend } from './use-activation-resend';
import { ConfirmActionDialog, type ConfirmActionState } from './ConfirmActionDialog';
import { CommandCenterShell, useShellTheme } from '@/components/admin/tenants/CommandCenterShell';
import { ReminderStatsPanel } from './ReminderStatsPanel';
import { PlatformSettingsPanel } from './PlatformSettingsPanel';
import { MobileMoneyTab } from './MobileMoneyTab';
import {
  ManualSubscriptionDialog,
  type ManualSubscriptionTarget,
} from './ManualSubscriptionDialog';
import { KeepOpenDialog, type KeepOpenTarget } from './KeepOpenDialog';
import { TenantList } from './TenantList';
import { TrashList } from './TrashList';
import { useTenantViews } from './use-tenant-views';
import type { PlatformConsoleProps } from './console-props';
import { ConsoleHeader } from './ConsoleHeader';
import { useDueGestures } from './due-dates/use-due-gestures';
import type { ActionResult } from './tenant-confirms';
import { CloseOptionsDialog } from './due-dates/CloseOptionsDialog';
import { DueDatesPanel } from './due-dates/DueDatesPanel';
import { ReadFailed } from './due-dates/DueStates';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { actionImpersonateTenant } from '@/app/actions/platform-admin';

type ConsoleTab = 'due' | 'active' | 'payments' | 'settings';

export function PlatformConsole({
  tenants,
  users,
  appVersion,
  dueDates,
  tenantsFailed = false,
  usersFailed = false,
  reminderStats,
  heartbeats,
  morningSummaryReady,
  supportPhone,
  mobileMoneyReview,
  renderedAt,
  keepOpenCounts,
  renewalWaits,
  pendingActivations,
  pendingTruncated,
  initialDark,
  followsSystemTheme = true,
}: PlatformConsoleProps) {
  const t = useTranslations('admin.platform');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { reverifiable, dialog } = useReverification();
  const { isDark, toggle } = useShellTheme(initialDark, followsSystemTheme);

  const [tab, setTab] = useState<ConsoleTab>('due');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmActionState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [subscriptionTarget, setSubscriptionTarget] = useState<ManualSubscriptionTarget | null>(
    null,
  );
  const [keepOpenTarget, setKeepOpenTarget] = useState<KeepOpenTarget | null>(null);
  const now = new Date(renderedAt).getTime();
  const { resendActivation, linkDialog } = useActivationResend(reverifiable, startTransition);

  const { query, search, showOnly, visible, deletedTenants, usersByTenant } = useTenantViews(
    tenants,
    users,
  );

  /** Run a server action, surface the outcome, refresh server data on success. */
  function run(fn: () => Promise<ActionResult>) {
    startTransition(async () => {
      const res = await reverifiable(fn);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(t(res.stillClosed ? 'doneStillClosed' : 'done'));
        setConfirm(null);
        router.refresh();
      }
    });
  }

  function impersonate(tenantId: string) {
    startTransition(async () => {
      const res = await reverifiable(() => actionImpersonateTenant(tenantId));
      if (res.error || !res.slug) {
        toast.error(res.error ?? t('done'));
        return;
      }
      window.open(`/sites/${res.slug}`, '_blank', 'noopener,noreferrer');
    });
  }

  const retry = () => startTransition(() => router.refresh());

  function subscribe(tn: { id: string; name: string; currency: string | null }) {
    setSubscriptionTarget({ id: tn.id, name: tn.name, currency: tn.currency });
  }

  function keepOpen(tn: { id: string; name: string }, currentEnd?: string | null) {
    setKeepOpenTarget({
      id: tn.id,
      name: tn.name,
      openedAt: Date.now(),
      already: keepOpenCounts ? (keepOpenCounts[tn.id] ?? 0) : null,
      currentEnd,
    });
  }

  const { onDueGesture, closing, setClosing, confirmClosing } = useDueGestures({
    tenants,
    run,
    onConfirm: setConfirm,
    onSubscription: subscribe,
    onKeepOpen: keepOpen,
    onImpersonate: impersonate,
    onTeam: (due) => {
      showOnly(due);
      setExpanded(due.id);
      setTab('active');
    },
    onPayments: () => setTab('payments'),
  });

  return (
    <CommandCenterShell isDark={isDark}>
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as ConsoleTab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <ConsoleHeader
          appVersion={appVersion}
          toReview={mobileMoneyReview?.items.length ?? 0}
          isDark={isDark}
          onToggleTheme={toggle}
        />

        <main
          id="main-content"
          className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 md:py-6"
        >
          <div className="mx-auto w-full max-w-5xl">
            <TabsContent value="due" className="mt-0">
              <DueDatesPanel
                dues={dueDates}
                tenants={tenants}
                renderedAt={renderedAt}
                emailReady={morningSummaryReady}
                pending={isPending}
                onGesture={onDueGesture}
                onRetry={retry}
              />
            </TabsContent>

            <TabsContent value="active" className="mt-0">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
                <Input
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchPlaceholder')}
                  className="h-11 sm:max-w-xs"
                />
                <Button className="min-h-[44px] shrink-0" onClick={() => setCreateOpen(true)}>
                  {t('createClient.open')}
                </Button>
              </div>
              {usersFailed && (
                <p role="alert" className="mb-3 text-sm text-status-error">
                  {t('dueDates.usersFailed')}
                </p>
              )}
              {tenantsFailed ? (
                <ReadFailed what="tenantsFailed" onRetry={retry} pending={isPending} />
              ) : (
                <>
                  {pendingTruncated && (
                    <p className="mb-3 text-xs text-app-text-secondary">
                      {t('createClient.pendingTruncated')}
                    </p>
                  )}
                  {visible.length === 0 ? (
                    <p className="py-10 text-center text-sm text-app-text-muted">
                      {t('noResults')}
                    </p>
                  ) : (
                    <TenantList
                      tenants={visible}
                      usersByTenant={usersFailed ? null : usersByTenant}
                      expanded={expanded}
                      onExpand={setExpanded}
                      now={now}
                      isPending={isPending}
                      renewalWaits={renewalWaits}
                      pendingActivations={pendingActivations}
                      run={run}
                      onConfirm={setConfirm}
                      onKeepOpen={(tn) => keepOpen(tn)}
                      onSubscription={subscribe}
                      onResend={resendActivation}
                      onImpersonate={impersonate}
                    />
                  )}
                </>
              )}
            </TabsContent>

            <TabsContent value="payments" className="mt-0">
              <MobileMoneyTab review={mobileMoneyReview} renderedAt={renderedAt} />
            </TabsContent>
            <TabsContent value="settings" className="mt-0 flex flex-col gap-8">
              <PlatformSettingsPanel
                morningSummaryReady={morningSummaryReady}
                heartbeats={heartbeats}
                supportPhone={supportPhone}
              />
              <section className="flex flex-col gap-3">
                <h2 className="text-sm font-semibold text-app-text">{t('reminders.tab')}</h2>
                <ReminderStatsPanel stats={reminderStats} />
              </section>
              {tenantsFailed ? (
                <ReadFailed what="tenantsFailed" onRetry={retry} pending={isPending} />
              ) : (
                <TrashList tenants={deletedTenants} now={now} isPending={isPending} run={run} />
              )}
            </TabsContent>
          </div>
        </main>
      </Tabs>

      <CloseOptionsDialog
        due={closing}
        canSuspend={!!tenants.find((x) => x.id === closing?.id)?.is_active}
        onClose={() => setClosing(null)}
        onSuspend={() => confirmClosing('suspend')}
        onDelete={() => confirmClosing('remove')}
      />
      <ConfirmActionDialog state={confirm} onClose={() => setConfirm(null)} pending={isPending} />
      <CreateClientDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        reverifiable={reverifiable}
      />
      {linkDialog}
      <ManualSubscriptionDialog
        target={subscriptionTarget}
        onClose={() => setSubscriptionTarget(null)}
        reverifiable={reverifiable}
      />
      <KeepOpenDialog
        target={keepOpenTarget}
        onClose={() => setKeepOpenTarget(null)}
        reverifiable={reverifiable}
      />
      {dialog}
    </CommandCenterShell>
  );
}
