'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { posteLabelKey } from '@/lib/permission-catalogue-ui';
import { toPostes } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CreateClientDialog } from './CreateClientDialog';
import { ActivationLinkPanel, type ActivationLinkOutcome } from './ActivationLinkPanel';
import { ConfirmActionDialog, type ConfirmActionState } from './ConfirmActionDialog';
import { UpdateAvailableBanner } from '@/components/admin/UpdateAvailableBanner';
import type { PlatformTenantRow, PlatformUserRow } from '@/types/platform-admin.types';
import type { ReminderRuleStats } from '@/services/reminders/reminder-stats';
import { ReminderStatsPanel } from './ReminderStatsPanel';
import { PlatformSettingsPanel } from './PlatformSettingsPanel';
import { MobileMoneyTab } from './MobileMoneyTab';
import {
  ManualSubscriptionDialog,
  type ManualSubscriptionTarget,
} from './ManualSubscriptionDialog';
import { KeepOpenDialog, type KeepOpenTarget } from './KeepOpenDialog';
import { isTrialOver, TenantDeadline, TenantStatusBadge } from './TenantStatus';
import { keepOpenRefusal } from '@/lib/billing/keep-open';
import type { RenewalWait } from '@/services/keep-open.service';
import { isSubscriptionUsable } from '@/lib/plans/features';
import type { SubscriptionStatus } from '@/types/billing';
import type { MobileMoneyReview } from '@/services/mobile-money-review.service';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import type { CronHeartbeat } from '@/services/platform-settings.service';
import {
  actionSuspendTenant,
  actionUnsuspendTenant,
  actionSoftDeleteTenant,
  actionRestoreTenant,
  actionBanAdminUser,
  actionUnbanAdminUser,
  actionSoftDeleteAdminUser,
  actionRestoreAdminUser,
  actionImpersonateTenant,
  actionSetTenantCustomDomain,
  actionResendActivation,
} from '@/app/actions/platform-admin';

interface PlatformConsoleProps {
  tenants: PlatformTenantRow[];
  users: PlatformUserRow[];
  /** Deploy sha this bundle was built from; drives the update-available control. */
  appVersion?: string;
  reminderStats: ReminderRuleStats[];
  heartbeats: CronHeartbeat[];
  morningSummaryReady: boolean;
  supportPhone: string;
  /** Paiements d'abonnement Orange Money a regarder (null si lecture impossible). */
  mobileMoneyReview: MobileMoneyReview | null;
  /** Heure du rendu serveur (ISO), pour juger le silence du telephone. */
  renderedAt: string;
  /** Combien de fois chaque restaurant a deja ete garde ouvert (null si illisible). */
  keepOpenCounts: Record<string, number> | null;
  renewalWaits: Record<string, RenewalWait>;
  /** Restaurants crees par la console dont le gerant n'a pas active son compte: id -> date du dernier lien. */
  pendingActivations: Record<string, string>;
  /** Plus d'activations en attente que la console n'en verifie (les plus anciennes sans badge). */
  pendingTruncated: boolean;
}

type ActionResult = { success?: boolean; error?: string; code?: string; stillClosed?: boolean };
// Cinq onglets ne tiennent pas sur une ligne a 375 px (mesure) : ils passent
// sur deux lignes en partageant la largeur, une seule ligne des `sm`.
const TAB_TRIGGER = 'flex-1 px-2 sm:flex-none sm:px-3';
type ConsoleTab = 'active' | 'trash' | 'payments' | 'reminders' | 'settings';

export function PlatformConsole({
  tenants,
  users,
  appVersion,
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
}: PlatformConsoleProps) {
  const t = useTranslations('admin.platform');
  const format = useFormatter();
  const tu = useTranslations('users');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { reverifiable, dialog } = useReverification();

  const [tab, setTab] = useState<ConsoleTab>('active');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmActionState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [linkOutcome, setLinkOutcome] = useState<ActivationLinkOutcome | null>(null);
  const [subscriptionTarget, setSubscriptionTarget] = useState<ManualSubscriptionTarget | null>(
    null,
  );

  const [keepOpenTarget, setKeepOpenTarget] = useState<KeepOpenTarget | null>(null);
  const now = new Date(renderedAt).getTime();

  const usersByTenant = useMemo(() => {
    const map = new Map<string, PlatformUserRow[]>();
    for (const u of users) {
      const list = map.get(u.tenant_id) ?? [];
      list.push(u);
      map.set(u.tenant_id, list);
    }
    return map;
  }, [users]);

  const liveTenants = useMemo(() => tenants.filter((x) => !x.deleted_at), [tenants]);
  const deletedTenants = useMemo(() => tenants.filter((x) => x.deleted_at), [tenants]);

  const visible = useMemo(() => {
    const base = tab === 'active' ? liveTenants : deletedTenants;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((x) => x.name.toLowerCase().includes(q) || x.slug.toLowerCase().includes(q));
  }, [tab, liveTenants, deletedTenants, query]);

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

  function resendActivation(tn: PlatformTenantRow) {
    startTransition(async () => {
      const res = await reverifiable(() => actionResendActivation(tn.id));
      if (res.error || !res.success) {
        toast.error(res.error ?? t('createClient.genericError'));
        return;
      }
      setLinkOutcome({
        restaurantName: tn.name,
        emailDelivered: res.emailDelivered ?? false,
        activationUrl: res.activationUrl ?? null,
        recovery: res.mode === 'recovery',
      });
      router.refresh();
    });
  }

  function userStatusBadge(u: PlatformUserRow) {
    if (u.deleted_at) return <Badge variant="destructive">{t('userDeleted')}</Badge>;
    // B77: deux etats distincts. Bloque par la plateforme (banned_at) se debloque
    // ici; desactive par son restaurant ne se reactive que par le restaurant.
    if (u.banned_at) return <Badge variant="warning">{t('userBanned')}</Badge>;
    if (!u.is_active) return <Badge variant="warning">{t('userDeactivated')}</Badge>;
    return <Badge variant="success">{t('userActive')}</Badge>;
  }

  // La console vit hors du shell admin: le theme sombre vient de `.dark` sur
  // <html> (next-themes), qui ne redefinit que les FONDS de statut. Les couleurs
  // de TEXTE de statut restaient celles du theme clair (2 a 2,4:1 sur fond
  // sombre). On reprend ici, en sombre seulement, les valeurs du shell admin.
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app-bg text-app-text dark:[--color-status-success:oklch(0.7_0.15_150)] dark:[--color-status-warning:#fbbf24] dark:[--color-status-error:#f87171] dark:[--color-status-info:#60a5fa]">
      <header className="flex flex-col gap-3 border-b border-app-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold sm:text-xl">{t('title')}</h1>
          <p className="text-sm text-app-text-secondary">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {appVersion && <UpdateAvailableBanner currentVersion={appVersion} collapsed />}
          <Link
            href="/admin/platform/retours-beta"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border px-4 text-sm text-app-text-secondary transition-colors hover:bg-app-hover"
          >
            {t('betaFeedbackLink')}
          </Link>
          <Link
            href="/admin/tenants"
            className="inline-flex min-h-[44px] items-center rounded-lg border border-app-border px-4 text-sm text-app-text-secondary transition-colors hover:bg-app-hover"
          >
            {t('back')}
          </Link>
        </div>
      </header>

      <main id="main-content" className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
          <Tabs value={tab} onValueChange={(v) => setTab(v as ConsoleTab)}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <TabsList className="h-auto w-full flex-wrap sm:w-fit sm:flex-nowrap">
                <TabsTrigger value="active" className={TAB_TRIGGER}>
                  {t('tabActive')}
                </TabsTrigger>
                <TabsTrigger value="trash" className={TAB_TRIGGER}>
                  {t('tabTrash')}
                  {deletedTenants.length > 0 ? ` (${deletedTenants.length})` : ''}
                </TabsTrigger>
                <TabsTrigger value="payments" className={TAB_TRIGGER}>
                  {t('mobileMoney.tab')}
                  {mobileMoneyReview && mobileMoneyReview.items.length > 0
                    ? ` (${mobileMoneyReview.items.length})`
                    : ''}
                </TabsTrigger>
                <TabsTrigger value="reminders" className={TAB_TRIGGER}>
                  {t('reminders.tab')}
                </TabsTrigger>
                <TabsTrigger value="settings" className={TAB_TRIGGER}>
                  {t('settings.tab')}
                </TabsTrigger>
              </TabsList>
              {(tab === 'active' || tab === 'trash') && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    aria-label={t('searchPlaceholder')}
                    className="sm:max-w-xs"
                  />
                  {tab === 'active' && (
                    <Button className="min-h-[44px] shrink-0" onClick={() => setCreateOpen(true)}>
                      {t('createClient.open')}
                    </Button>
                  )}
                </div>
              )}
            </div>

            <TabsContent value="active" className="mt-4">
              {pendingTruncated && (
                <p className="mb-3 text-xs text-app-text-secondary">
                  {t('createClient.pendingTruncated')}
                </p>
              )}
              {visible.length === 0 ? (
                <p className="py-10 text-center text-sm text-app-text-muted">{t('noResults')}</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {visible.map((tn) => {
                    const tenantUsers = usersByTenant.get(tn.id) ?? [];
                    const isOpen = expanded === tn.id;
                    const usable = isSubscriptionUsable(
                      tn.subscription_status as SubscriptionStatus,
                    );
                    const canKeepOpen = keepOpenRefusal(tn, now) === null;
                    // Restaurant arrete faute d'abonnement: les gestes qui le
                    // rouvrent passent devant, en plein.
                    const needsPayment = !usable || isTrialOver(tn, now);
                    return (
                      <li
                        key={tn.id}
                        className="rounded-xl border border-app-border bg-app-elevated p-4"
                      >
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
                                onClick={() =>
                                  setKeepOpenTarget({
                                    id: tn.id,
                                    name: tn.name,
                                    openedAt: Date.now(),
                                    already: keepOpenCounts ? (keepOpenCounts[tn.id] ?? 0) : null,
                                  })
                                }
                              >
                                {t('keepOpen.action')}
                              </Button>
                            )}
                            <Button
                              variant={needsPayment && !canKeepOpen ? 'default' : 'outline'}
                              size="sm"
                              className="min-h-[44px]"
                              disabled={isPending}
                              onClick={() =>
                                setSubscriptionTarget({
                                  id: tn.id,
                                  name: tn.name,
                                  currency: tn.currency,
                                })
                              }
                            >
                              {t('manualSubscription.action')}
                            </Button>
                            {pendingActivations[tn.id] && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="min-h-[44px]"
                                disabled={isPending}
                                onClick={() => resendActivation(tn)}
                              >
                                {t('createClient.resend')}
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="min-h-[44px]"
                              disabled={isPending}
                              onClick={() =>
                                setConfirm({
                                  title: t('domainTitle', { name: tn.name }),
                                  description: t('domainDesc'),
                                  confirmLabel: t('domainSave'),
                                  withReason: true,
                                  reasonLabel: t('domainLabel'),
                                  reasonPlaceholder: tn.custom_domain ?? 'menu.monresto.com',
                                  onConfirm: (domain) =>
                                    run(() => actionSetTenantCustomDomain(tn.id, domain ?? '')),
                                })
                              }
                            >
                              {t('actionDomain')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="min-h-[44px]"
                              disabled={isPending}
                              onClick={() => impersonate(tn.id)}
                            >
                              {t('actionImpersonate')}
                            </Button>
                            {tn.is_active ? (
                              <Button
                                variant="outline"
                                size="sm"
                                className="min-h-[44px]"
                                disabled={isPending}
                                onClick={() =>
                                  setConfirm({
                                    title: t('confirmSuspendTitle'),
                                    description: [
                                      t('confirmSuspendDesc', { name: tn.name }),
                                      tn.stripe_subscription_id && t('cardSuspendWarning'),
                                    ]
                                      .filter(Boolean)
                                      .join(' '),
                                    confirmLabel: t('actionSuspend'),
                                    withReason: true,
                                    onConfirm: (reason) =>
                                      run(() => actionSuspendTenant(tn.id, reason)),
                                  })
                                }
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
                              onClick={() =>
                                setConfirm({
                                  title: t('confirmDeleteTitle'),
                                  description: [
                                    t('confirmDeleteDesc', { name: tn.name }),
                                    tn.stripe_subscription_id && t('cardDeleteWarning'),
                                  ]
                                    .filter(Boolean)
                                    .join(' '),
                                  confirmLabel: t('actionDelete'),
                                  destructive: true,
                                  withReason: true,
                                  requireText: tn.name,
                                  onConfirm: (reason) =>
                                    run(() => actionSoftDeleteTenant(tn.id, reason)),
                                })
                              }
                            >
                              {t('actionDelete')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="min-h-[44px]"
                              onClick={() => setExpanded(isOpen ? null : tn.id)}
                            >
                              {t('manageUsers')} ({tenantUsers.length})
                            </Button>
                          </div>
                        </div>

                        {isOpen && (
                          <ul className="mt-3 flex flex-col gap-2 border-t border-app-border pt-3">
                            {tenantUsers.length === 0 ? (
                              <li className="text-xs text-app-text-muted">{t('noUsers')}</li>
                            ) : (
                              tenantUsers.map((u) => (
                                <li
                                  key={u.id}
                                  className="flex flex-col gap-2 rounded-lg bg-app-bg p-3 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="flex min-w-0 flex-col gap-1">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <span className="truncate text-sm" title={u.email}>
                                        {u.email}
                                      </span>
                                      <span className="shrink-0">{userStatusBadge(u)}</span>
                                    </div>
                                    <span className="text-xs text-app-text-muted">
                                      {/* Libelles des postes, pas leurs codes. */}
                                      {u.postes?.length
                                        ? toPostes(u.postes)
                                            .map((poste) => tu(posteLabelKey(poste)))
                                            .join(' + ')
                                        : '-'}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {u.banned_at ? (
                                      !u.deleted_at && (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="min-h-[44px]"
                                          disabled={isPending}
                                          onClick={() => run(() => actionUnbanAdminUser(u.id))}
                                        >
                                          {t('unbanUser')}
                                        </Button>
                                      )
                                    ) : (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="min-h-[44px]"
                                        disabled={isPending}
                                        onClick={() =>
                                          setConfirm({
                                            title: t('confirmBanTitle'),
                                            description: t('confirmBanDesc', { email: u.email }),
                                            confirmLabel: t('banUser'),
                                            withReason: true,
                                            onConfirm: (reason) =>
                                              run(() => actionBanAdminUser(u.id, reason)),
                                          })
                                        }
                                      >
                                        {t('banUser')}
                                      </Button>
                                    )}
                                    {u.deleted_at ? (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="min-h-[44px]"
                                        disabled={isPending}
                                        onClick={() => run(() => actionRestoreAdminUser(u.id))}
                                      >
                                        {t('restoreUser')}
                                      </Button>
                                    ) : (
                                      <Button
                                        variant="destructive"
                                        size="sm"
                                        className="min-h-[44px] bg-status-error-solid hover:bg-status-error-solid/90"
                                        disabled={isPending}
                                        onClick={() =>
                                          setConfirm({
                                            title: t('confirmDeleteUserTitle'),
                                            description: t('confirmDeleteUserDesc', {
                                              email: u.email,
                                            }),
                                            confirmLabel: t('deleteUser'),
                                            destructive: true,
                                            withReason: true,
                                            onConfirm: (reason) =>
                                              run(() => actionSoftDeleteAdminUser(u.id, reason)),
                                          })
                                        }
                                      >
                                        {t('deleteUser')}
                                      </Button>
                                    )}
                                  </div>
                                </li>
                              ))
                            )}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>

            <TabsContent value="trash" className="mt-4">
              {visible.length === 0 ? (
                <p className="py-10 text-center text-sm text-app-text-muted">
                  {query.trim() ? t('noTrashMatch', { query: query.trim() }) : t('emptyTrash')}
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {visible.map((tn) => (
                    <li
                      key={tn.id}
                      className="flex flex-col gap-3 rounded-xl border border-app-border bg-app-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium" title={tn.name}>
                            {tn.name}
                          </span>
                          <span className="shrink-0">
                            <TenantStatusBadge tn={tn} now={now} />
                          </span>
                        </div>
                        <span className="truncate text-xs text-app-text-secondary" title={tn.slug}>
                          {tn.slug}
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-[44px]"
                        disabled={isPending}
                        onClick={() => run(() => actionRestoreTenant(tn.id))}
                      >
                        {t('actionRestore')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
            <TabsContent value="payments" className="mt-4">
              <MobileMoneyTab review={mobileMoneyReview} renderedAt={renderedAt} />
            </TabsContent>
            <TabsContent value="reminders" className="mt-4">
              <ReminderStatsPanel stats={reminderStats} />
            </TabsContent>
            <TabsContent value="settings" className="mt-4">
              <PlatformSettingsPanel
                morningSummaryReady={morningSummaryReady}
                heartbeats={heartbeats}
                supportPhone={supportPhone}
              />
            </TabsContent>
          </Tabs>
        </div>
      </main>

      <ConfirmActionDialog state={confirm} onClose={() => setConfirm(null)} pending={isPending} />
      <CreateClientDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        reverifiable={reverifiable}
      />
      <Dialog open={linkOutcome !== null} onOpenChange={(o) => !o && setLinkOutcome(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('createClient.resendTitle')}</DialogTitle>
            <DialogDescription>{linkOutcome?.restaurantName}</DialogDescription>
          </DialogHeader>
          {linkOutcome && <ActivationLinkPanel outcome={linkOutcome} />}
          <DialogFooter>
            <Button className="min-h-[44px]" onClick={() => setLinkOutcome(null)}>
              {t('createClient.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
    </div>
  );
}
