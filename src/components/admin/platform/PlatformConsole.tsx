'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { actionImpersonateTenant } from '@/app/actions/platform-admin';
import { useShellTheme } from '@/components/admin/tenants/CommandCenterShell';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';
import { ComptesDialog } from './ComptesDialog';
import { ConfirmActionDialog, type ConfirmActionState } from './ConfirmActionDialog';
import type { PlatformConsoleProps } from './console-props';
import { CreateClientDialog } from './CreateClientDialog';
import { CloseOptionsDialog } from './due-dates/CloseOptionsDialog';
import { DueDatesPanel } from './due-dates/DueDatesPanel';
import { useDueGestures } from './due-dates/use-due-gestures';
import { aTraiter, clientsDe } from './espace/client';
import { PageClients } from './espace/PageClients';
import { EspaceProvider } from './espace/contexte';
import { Coquille } from './espace/Coquille';
import { Fiche } from './espace/Fiche';
import { FicheIntrouvable } from './espace/FicheIntrouvable';
import { PagePaiements } from './espace/PagePaiements';
import { PageReglages } from './espace/PageReglages';
import { LISTE_VIDE } from './espace/use-liste';
import { useNavigation } from './espace/use-navigation';
import { VueEnsemble } from './espace/VueEnsemble';
import { KeepOpenDialog, type KeepOpenTarget } from './KeepOpenDialog';
import {
  ManualSubscriptionDialog,
  type ManualSubscriptionTarget,
} from './ManualSubscriptionDialog';
import type { ActionResult } from './tenant-confirms';
import { useActivationResend } from './use-activation-resend';

/** La console : ses donnees, ses fenetres et la page ouverte. */
export function PlatformConsole({
  tenants,
  users,
  appVersion,
  dueDates,
  tenantsFailed = false,
  usersFailed = false,
  dashboard,
  accountName,
  reminderStats,
  heartbeats,
  morningSummaryReady,
  supportPhone,
  mobileMoneyReview,
  renderedAt,
  keepOpenCounts,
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
  const { vue, id, aller, ouvrirFiche } = useNavigation();

  const [liste, setListe] = useState(LISTE_VIDE);
  const [confirm, setConfirm] = useState<ConfirmActionState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [subscriptionTarget, setSubscriptionTarget] = useState<ManualSubscriptionTarget | null>(
    null,
  );
  const [keepOpenTarget, setKeepOpenTarget] = useState<KeepOpenTarget | null>(null);
  const [comptesDe, setComptesDe] = useState<string | null>(null);
  const now = Date.parse(renderedAt);
  const { resendActivation, linkDialog } = useActivationResend(reverifiable, startTransition);

  const clients = useMemo(
    () => clientsDe(tenants, dueDates, users, new Date(renderedAt)),
    [tenants, dueDates, users, renderedAt],
  );
  const ouvert = id ? clients.find((c) => c.id === id) : undefined;

  /** Run a server action, surface the outcome, refresh server data on success. */
  function run(fn: () => Promise<ActionResult>) {
    startTransition(async () => {
      // Reseau coupe : le dire, sans perdre la fenetre ouverte.
      const res = await reverifiable(fn).catch((): ActionResult => ({
        error: t('createClient.genericError'),
      }));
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
      const res = await reverifiable(() => actionImpersonateTenant(tenantId)).catch(() => null);
      if (!res || res.error || !res.slug) {
        toast.error(res?.error ?? t('createClient.genericError'));
        return;
      }
      window.open(`/sites/${res.slug}`, '_blank', 'noopener,noreferrer');
    });
  }

  const relire = () => startTransition(() => router.refresh());

  const { onDueGesture, closing, setClosing, confirmClosing } = useDueGestures({
    tenants,
    run,
    onConfirm: setConfirm,
    onSubscription: (tn) =>
      setSubscriptionTarget({ id: tn.id, name: tn.name, currency: tn.currency }),
    onKeepOpen: (tn, currentEnd) =>
      setKeepOpenTarget({
        id: tn.id,
        name: tn.name,
        openedAt: Date.now(),
        already: keepOpenCounts ? (keepOpenCounts[tn.id] ?? 0) : null,
        currentEnd,
      }),
    onImpersonate: impersonate,
    onTeam: (due) => setComptesDe(due.id),
    onFile: (due) => ouvrirFiche(due.id),
    onPayments: () => aller('paiements'),
  });

  function page() {
    if (vue === 'echeances') {
      return (
        <div className="mx-auto w-full max-w-5xl p-4 md:p-5">
          <DueDatesPanel
            dues={dueDates}
            tenants={tenants}
            renderedAt={renderedAt}
            emailReady={morningSummaryReady}
            pending={isPending}
            onGesture={onDueGesture}
            onRetry={relire}
          />
        </div>
      );
    }
    if (vue === 'paiements') {
      return (
        <PagePaiements
          review={mobileMoneyReview}
          renderedAt={renderedAt}
          mouvements={dashboard.movements}
          clients={clients}
        />
      );
    }
    if (vue === 'reglages') {
      return (
        <PageReglages
          heartbeats={heartbeats}
          supportPhone={supportPhone}
          morningSummaryReady={morningSummaryReady}
          reminderStats={reminderStats}
          corbeille={tenantsFailed ? null : tenants.filter((x) => x.deleted_at)}
          run={run}
        />
      );
    }
    if (vue === 'clients' && ouvert) {
      return (
        <Fiche
          key={ouvert.id}
          client={ouvert}
          dernierLien={pendingActivations?.[ouvert.id]}
          onRetour={() => aller('clients')}
          onRenvoyer={() => resendActivation(ouvert.tenant)}
        />
      );
    }
    if (vue === 'clients' && id && !tenantsFailed) {
      return <FicheIntrouvable onRetour={() => aller('clients')} />;
    }
    if (vue === 'clients') {
      return (
        <PageClients
          clients={clients}
          etat={liste}
          onEtat={setListe}
          enAttente={pendingActivations ?? {}}
          lectures={{
            tenants: !tenantsFailed,
            echeances: dueDates !== null,
            comptes: !usersFailed,
            activations: pendingActivations !== null,
            activationsCoupees: pendingTruncated,
          }}
          onNouveau={() => setCreateOpen(true)}
        />
      );
    }
    return (
      <VueEnsemble
        chiffres={dashboard}
        clients={clients}
        tenantsLus={!tenantsFailed}
        echeancesLues={dueDates !== null}
      />
    );
  }

  return (
    <EspaceProvider
      value={{
        now,
        pending: isPending,
        aller,
        ouvrirFiche,
        onGeste: (client, geste) => onDueGesture(client.due, geste),
        relire,
      }}
    >
      <Coquille
        vue={vue}
        surListe={vue === 'clients' && !id}
        clients={clients}
        comptes={{
          clients: tenantsFailed ? undefined : clients.length,
          echeances: aTraiter(clients).length,
          paiements: mobileMoneyReview?.items.length,
        }}
        compte={{ nom: accountName, isDark, onTheme: toggle }}
        appVersion={appVersion}
      >
        {page()}
      </Coquille>

      <CloseOptionsDialog
        due={closing}
        canSuspend={!!tenants.find((x) => x.id === closing?.id)?.is_active}
        onClose={() => setClosing(null)}
        onSuspend={() => confirmClosing('suspend')}
        onDelete={() => confirmClosing('remove')}
      />
      <ComptesDialog
        tenant={tenants.find((x) => x.id === comptesDe) ?? null}
        comptes={usersFailed ? null : users.filter((u) => u.tenant_id === comptesDe)}
        pending={isPending}
        onClose={() => setComptesDe(null)}
        run={run}
        onConfirm={setConfirm}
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
    </EspaceProvider>
  );
}
