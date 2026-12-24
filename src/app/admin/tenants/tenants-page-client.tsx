'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { clearAdminSessionStorage } from '@/lib/admin-session-storage';
import { createClient } from '@/lib/supabase/client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import { AddRestaurantWizard } from '@/components/admin/AddRestaurantWizard';
import { AlertsCard } from '@/components/admin/tenants/AlertsCard';
import { ChartAreaInteractive } from '@/components/admin/tenants/ChartAreaInteractive';
import { CommandCenterShell, useShellTheme } from '@/components/admin/tenants/CommandCenterShell';
import { EstablishmentCard } from '@/components/admin/tenants/EstablishmentCard';
import { FirstSteps } from '@/components/admin/tenants/FirstSteps';
import { KpiRow } from '@/components/admin/tenants/KpiRow';
import { RecentActivityCard } from '@/components/admin/tenants/RecentActivityCard';
import { TenantsHeader } from '@/components/admin/tenants/TenantsHeader';
import { TenantsListDialog } from '@/components/admin/tenants/TenantsListDialog';
import { BUTTON_SIZE, timeOf } from '@/components/admin/tenants/format';
import type { ChartPeriod, LocationStat, Tenant } from '@/types/command-center.types';
import { commonCurrency, isLocked } from './command-center.derive';
import { useCommandCenterData } from './use-command-center-data';

const CARDS_SHOWN = 3;

interface TenantsPageClientProps {
  serverMode: 'superadmin' | 'owner';
  serverUserName: string;
  /** Restaurants avec chiffres (50 au plus pour le super administrateur). */
  serverTenants: Tenant[];
  /** Annuaire complet sans chiffres (super administrateur), pour la recherche. */
  serverDirectory?: Tenant[];
  /** Comptes exacts, calcules par le serveur. */
  serverTotalLocations: number;
  serverActiveLocations: number;
  /** Theme lu par le serveur dans le cookie du tableau de bord. */
  initialDark?: boolean;
  followsSystemTheme?: boolean;
  appVersion?: string;
}

export default function TenantsPageClient({
  serverMode,
  serverUserName,
  serverTenants,
  serverDirectory,
  serverTotalLocations,
  serverActiveLocations,
  initialDark,
  followsSystemTheme = false,
  appVersion,
}: TenantsPageClientProps) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const t = useTranslations('admin.tenants.commandCenter');
  const locale = useLocale();
  const superAdmin = serverMode === 'superadmin';
  const { isDark, toggle } = useShellTheme(initialDark, followsSystemTheme);

  const [period, setPeriod] = useState<ChartPeriod>('30d');
  const [showWizard, setShowWizard] = useState(false);
  const [showFullList, setShowFullList] = useState(false);

  const data = useCommandCenterData({ tenants: serverTenants, superAdmin }, period);
  const { locations, totals, alerts, figuresUnavailable, refresh } = data;

  const count = serverTotalLocations;
  const multiTenant = count > 1;
  const currency = commonCurrency(serverTenants);
  const mixed = serverTenants.length > 0 && currency === null;

  // Les restaurants avec une alerte d'abord.
  const cards = useMemo(() => {
    const alerted = new Set(alerts.map((a) => a.tenantId));
    return locations.toSorted(
      (a, b) => Number(alerted.has(b.tenant.id)) - Number(alerted.has(a.tenant.id)),
    );
  }, [locations, alerts]);

  // Au-dela des restaurants charges, l'annuaire permet de tout retrouver: leurs
  // chiffres sont inconnus, affiches "-" et jamais comme zero.
  const dialogLocations = useMemo<LocationStat[]>(() => {
    const loaded = new Set(serverTenants.map((tenant) => tenant.id));
    const others = (serverDirectory ?? [])
      .filter((tenant) => !loaded.has(tenant.id))
      .map((tenant) => ({
        tenant,
        revenue: 0,
        revenue_yesterday: 0,
        orders: 0,
        orders_yesterday: 0,
        pending: 0,
        figures_unavailable: true,
      }));
    return [...cards, ...others];
  }, [serverDirectory, serverTenants, cards]);

  const go = useCallback((path: string) => router.push(path), [router]);
  const actions = useMemo(
    () => ({
      onOpen: (slug: string) => go(`/sites/${slug}/admin`),
      onMenu: (slug: string) => go(`/sites/${slug}`),
      onQr: (slug: string) => go(`/sites/${slug}/admin/qr-codes`),
      onSubscription: (slug: string) => go(`/sites/${slug}/admin/subscription`),
    }),
    [go],
  );
  const handleLogout = useCallback(async () => {
    clearAdminSessionStorage();
    await supabase.auth.signOut();
    router.push('/login');
  }, [router, supabase]);

  if (data.loading) {
    return (
      <CommandCenterShell isDark={isDark}>
        <div className="flex h-full items-center justify-center px-6">
          <CenteredSkeleton />
        </div>
        {/* Pendant la saisie du code, le chargement reste en cours: la boite doit exister ici aussi. */}
        {data.reverificationDialog}
      </CommandCenterShell>
    );
  }

  // "Premiers pas" seulement sans aucune vente aujourd'hui ni hier (audit
  // d'equipe du 2026-11-27, onboarding #28).
  const firstRun = !superAdmin && totals !== null && !totals.had_activity && locations.length > 0;
  const title = superAdmin
    ? t('header.titlePlatform')
    : t(multiTenant ? 'header.titleMine' : 'header.titleSingle');

  return (
    <CommandCenterShell isDark={isDark}>
      <TenantsHeader
        title={title}
        note={
          count > serverTenants.length
            ? t('header.firstOnly', { count: serverTenants.length, total: count })
            : undefined
        }
        searchCount={dialogLocations.length}
        onSearch={() => setShowFullList(true)}
        isSuperAdmin={superAdmin}
        onRefresh={refresh}
        isRefreshing={data.isRefreshing}
        onAdd={superAdmin ? undefined : () => setShowWizard(true)}
        isDark={isDark}
        onToggleTheme={toggle}
        onLogout={handleLogout}
        userName={serverUserName || t('header.user')}
        appVersion={appVersion}
      />

      <main id="main-content" className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-[1400px] flex-col gap-3 px-4 py-3 sm:px-6">
          {(data.error || data.truncated) && (
            <Alert
              variant={data.error ? 'destructive' : 'default'}
              className="flex items-center justify-between gap-3 py-2"
            >
              <AlertDescription>
                {data.error ? t('errors.fetchFailed') : t('errors.truncated')}
                {data.error &&
                  data.updatedAt &&
                  ` ${t('errors.stale', { time: timeOf(data.updatedAt, locale) })}`}
              </AlertDescription>
              {data.error && (
                <Button
                  variant="outline"
                  className={BUTTON_SIZE}
                  onClick={refresh}
                  disabled={data.isRefreshing}
                >
                  {t('errors.retry')}
                </Button>
              )}
            </Alert>
          )}

          {serverTenants.length === 0 ? (
            // Compte sans etablissement: le dire, ne pas imiter une panne.
            <p className="py-12 text-center text-sm text-muted-foreground">{t('empty')}</p>
          ) : (
            <>
              <KpiRow
                totals={totals}
                currency={currency}
                online={serverActiveLocations}
                total={count}
              />

              <div
                className={
                  multiTenant ? 'grid grid-cols-1 gap-3 md:grid-cols-3' : 'grid grid-cols-1 gap-3'
                }
              >
                {cards.slice(0, CARDS_SHOWN).map((location) => (
                  <EstablishmentCard
                    key={location.tenant.id}
                    location={location}
                    showFigures={multiTenant}
                    mixedCurrencies={mixed}
                    alert={alerts.find((a) => a.tenantId === location.tenant.id)}
                    {...actions}
                  />
                ))}
              </div>
              {dialogLocations.length > CARDS_SHOWN && (
                <Button
                  variant="outline"
                  className={`self-center ${BUTTON_SIZE}`}
                  onClick={() => setShowFullList(true)}
                >
                  {t('card.seeAll', { count: dialogLocations.length })}
                </Button>
              )}

              {firstRun ? (
                <FirstSteps
                  tenant={(locations.find((l) => !isLocked(l.tenant)) ?? locations[0]).tenant}
                  multiTenant={multiTenant}
                />
              ) : (
                <div className="grid flex-1 grid-cols-1 gap-3 md:min-h-64 md:basis-0 md:grid-cols-4 md:grid-rows-[minmax(0,1fr)]">
                  <ChartAreaInteractive
                    data={data.chartData}
                    period={period}
                    onPeriodChange={setPeriod}
                    isLoading={data.isChartLoading}
                    mixedCurrencies={mixed}
                    failed={data.chartError}
                    truncated={data.chartTruncated}
                    onRetry={refresh}
                  />
                  <AlertsCard alerts={alerts} unavailable={figuresUnavailable} isDark={isDark} />
                  <RecentActivityCard
                    orders={data.recentOrders}
                    unavailable={figuresUnavailable}
                    stale={data.error}
                    updatedAt={data.updatedAt}
                    multiTenant={multiTenant}
                    mixedCurrencies={mixed}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <TenantsListDialog
        open={showFullList}
        onOpenChange={setShowFullList}
        locations={dialogLocations}
        alerts={alerts}
        mixedCurrencies={mixed}
        isDark={isDark}
        {...actions}
      />

      {data.reverificationDialog}

      {showWizard && (
        <AddRestaurantWizard
          onClose={() => {
            setShowWizard(false);
            router.refresh();
          }}
          onSuccess={(slug) => {
            setShowWizard(false);
            router.push(`/sites/${slug}/admin`);
          }}
        />
      )}
    </CommandCenterShell>
  );
}
