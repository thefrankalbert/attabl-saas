import { NextIntlClientProvider } from 'next-intl';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTenant } from '@/lib/cache';
import { PaymentMethodsProvider } from '@/contexts/PaymentMethodsContext';
import {
  DEFAULT_PAYMENT_METHODS,
  paymentCountryOf,
  paymentMethodsForCountry,
} from '@/lib/payments/methods';
import { redirectToLogin, redirectToUnauthorized } from '@/lib/auth/redirect-to-main';
import { enforceMfa, enforcePasswordStepDone, enforcePlateforme } from '@/lib/auth/mfa-guard';
import { FENETRE_SENSIBLE_SECONDES } from '@/lib/auth/session-plateforme';
import { tracerAccesProprietaireVirtuel } from '@/lib/auth/trace-proprietaire-virtuel';
import { AdminLayoutClient } from '@/components/admin/AdminLayoutClient';
import { SubscriptionProvider } from '@/contexts/SubscriptionContext';
import { PermissionsProvider } from '@/contexts/PermissionsContext';
import { SubscriptionBanners } from '@/components/admin/SubscriptionBanners';
import { TrialNotice } from '@/components/admin/TrialNotice';
import { AdminIdleWrapper } from '@/components/admin/AdminIdleWrapper';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { OfflineIndicator } from '@/components/admin/OfflineIndicator';
import { OutboxIdentity } from '@/components/shared/OutboxIdentity';
import { OrderReadyAlert } from '@/components/admin/OrderReadyAlert';
import { APP_VERSION } from '@/lib/app-version';
import { resolveTenantTimezone } from '@/lib/timezones';
import { CommandPalette } from '@/components/features/command-palette/CommandPalette';
import { ShortcutsProvider } from '@/contexts/ShortcutsContext';
import { AdminBreadcrumbs } from '@/components/admin/AdminBreadcrumbs';
import { NotificationCenter } from '@/components/admin/NotificationCenter';
import { SupportWhatsappButton } from '@/components/admin/SupportWhatsappButton';
import { AdminContentWrapper } from '@/components/admin/AdminContentWrapper';
import { OnboardingGate } from '@/components/admin/OnboardingGate';
import { SoundProvider } from '@/contexts/SoundContext';
import {
  kitchenMayFinishForTenant,
  menuVisibleDaysLeftForTenant,
  resolveDisplayedSubscriptionStatus,
} from '@/lib/billing/lapsed-trial';
import { LockedSubscriptionRedirect } from '@/components/admin/LockedSubscriptionRedirect';
import { tenantLockReason } from '@/lib/billing/tenant-lock';
import { isTrialActive } from '@/lib/plans/features';
import type { SubscriptionStatus } from '@/types/billing';
import type { PermissionMap, Poste } from '@/types/permission.types';
import { NO_LEVELS, toPermissionMap, toPostes, type PermissionLevels } from '@/lib/permissions';
import { resolveMemberLevels } from '@/lib/auth/member-rights';
import { logger } from '@/lib/logger';
import { isCardPaymentOpen } from '@/lib/stripe/card-payment';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';
import { cookies } from 'next/headers';
import {
  SIDEBAR_COOKIE,
  THEME_COOKIE,
  parseDarkTheme,
  parseSidebarCollapsed,
  themeFollowsSystem,
} from '@/lib/admin-shell-prefs';

export const dynamic = 'force-dynamic';

interface AdminUser {
  id: string;
  user_id: string;
  tenant_id: string;
  postes: Poste[];
  name?: string;
  permission_overrides?: PermissionMap | null;
}

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ site: string }>;
}) {
  const { site } = await params;
  const tenantSlug = await resolvePageTenantSlug(site);

  // Run tenant fetch + auth check in PARALLEL to cut latency
  const supabase = await createClient();
  const [
    tenant,
    {
      data: { user },
      error: authError,
    },
  ] = await Promise.all([getTenant(tenantSlug), supabase.auth.getUser()]);

  if (!tenant) {
    redirectToLogin();
  }

  let adminUser: AdminUser | null = null;
  let viaSuperAdmin = false;
  let isPlatformOperator = false;

  if (authError || !user) {
    redirectToLogin();
  } else {
    // First, check if the user is a direct member of this tenant.
    // Banned (is_active=false) or soft-deleted (deleted_at) memberships must NOT
    // grant dashboard access - a super-admin ban has to fully lock the user out,
    // not just block writes. Excluding them here drops through to the
    // super-admin check and ultimately redirectToUnauthorized().
    const { data: adminData } = await supabase
      .from('admin_users')
      .select(
        'id, user_id, tenant_id, email, full_name, postes, is_active, is_super_admin, permission_overrides',
      )
      .eq('user_id', user.id)
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .maybeSingle();

    if (adminData) {
      isPlatformOperator = adminData.is_super_admin === true;
      adminUser = {
        id: adminData.id,
        user_id: adminData.user_id,
        tenant_id: adminData.tenant_id,
        postes: toPostes(adminData.postes),
        name: adminData.full_name ?? adminData.email ?? undefined,
        permission_overrides: toPermissionMap(adminData.permission_overrides),
      };
    } else {
      // Not a direct member - check if the user is a super_admin (can access any tenant).
      // A revoked operator (banned / soft-deleted) must NOT keep this access, so
      // only a LIVE super-admin membership counts.
      const { data: superAdminCheck } = await supabase
        .from('admin_users')
        .select('id, user_id, tenant_id, full_name')
        .eq('user_id', user.id)
        .eq('is_super_admin', true)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!superAdminCheck) {
        redirectToUnauthorized();
      }

      // Super admin: create a virtual admin entry with owner-level access
      viaSuperAdmin = true;
      adminUser = {
        id: superAdminCheck.id,
        user_id: superAdminCheck.user_id,
        tenant_id: tenant.id,
        postes: ['owner'],
        name: superAdminCheck.full_name ?? undefined,
        permission_overrides: null,
      };
    }
  }

  // Lien "mot de passe oublie" consomme mais mot de passe pas encore change: la
  // session est complete, on renvoie vers /reset-password avant tout le reste.
  enforcePasswordStepDone(user);

  // Double authentification (K6.13): un compte qui l'a activee n'entre pas en
  // session aal1 (elle ne vaut pas plus qu'avant le code). Le super
  // administrateur, entre ici sans etre membre, doit l'avoir activee.
  await enforceMfa(supabase, user, {
    next: `/sites/${tenantSlug}/admin`,
    requireEnrollment: viaSuperAdmin,
  });
  // Le proprietaire virtuel n'entre qu'avec une session de plateforme conforme:
  // facteurs approuves et dernier code de moins de 15 min (sinon /auth/mfa).
  // Audit L2-M1: 12 h laissaient une session volee agir en proprietaire dans
  // tout restaurant. La fenetre est celle des ecritures (getAuthenticatedUserWithTenant):
  // une ecriture refusee pour code trop ancien se resout en rechargeant la
  // page, qui renvoie ici vers la saisie du code.
  if (viaSuperAdmin) {
    await enforcePlateforme(supabase, user, {
      next: `/sites/${tenantSlug}/admin`,
      recentWithinSeconds: FENETRE_SENSIBLE_SECONDES,
    });
    // Trace au journal de la plateforme, quel que soit le chemin d'entree (URL
    // directe comprise), une ligne par heure. Lecture seule ici: une panne du
    // journal est journalisee par l'appel et n'empeche pas l'affichage; les
    // ecritures, elles, la refusent.
    await tracerAccesProprietaireVirtuel({ userId: user.id, email: user.email }, tenant.id, 'page');
  }

  // Fetch all tenants managed by this user (for tenant switcher). Exclude
  // banned / soft-deleted memberships so a locked-out link never shows.
  const { data: userTenantLinks } = await supabase
    .from('admin_users')
    .select('tenant_id, tenants(id, name, slug)')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .is('deleted_at', null);

  const userTenants = (userTenantLinks ?? [])
    .map((link) => {
      // Supabase join type gap
      const t = link.tenants as unknown as { id: string; name: string; slug: string } | null;
      return t ? { id: t.id, name: t.name, slug: t.slug } : null;
    })
    .filter((t): t is { id: string; name: string; slug: string } => t !== null);

  // Fire-and-forget: update last_active_at
  void (async () => {
    try {
      const adminClient = createAdminClient();
      const now = new Date().toISOString();

      await adminClient.from('tenants').update({ last_active_at: now }).eq('id', tenant.id);
    } catch (err) {
      logger.warn('Admin layout: background activity tracking failed', { err });
    }
  })();

  // Essai expire, pas encore gele: le cron `freeze-expired-trials` ne passe
  // qu'a 02:00, et le proxy (fichier protege) ne coupe que `frozen`. Entre les
  // deux, le restaurateur ne voyait aucune banniere alors que ses ecritures
  // sont deja refusees (tenantLockReason). On montre donc a l'interface l'etat
  // que le cron ecrira: `frozen` (regle et tests dans lib/billing/lapsed-trial).
  // `stripe_subscription_id` n'y est lu, en service_role, que dans ce cas rare.
  // Son contrat d'appartenance est rempli plus haut: membre actif de
  // `tenant.id`, ou super-admin, sinon redirectToUnauthorized().
  //
  // Une lecture en echec donne `frozen`, comme la garde serveur qui refuse un
  // restaurant illisible. Le restaurateur est alors envoye sur la page
  // d'abonnement - qui relit elle-meme les identifiants et ne propose donc pas
  // un second abonnement sur la foi de cette panne.
  const displayedStatus = await resolveDisplayedSubscriptionStatus(tenant.id, {
    subscription_status: tenant.subscription_status,
    trial_ends_at: tenant.trial_ends_at,
  });

  // Installation inachevee: le proprietaire la termine avant d'entrer. Dans
  // l'espace, il pouvait prendre une commande avec la devise par defaut de la
  // base (XAF); la devise etait alors figee et le lancement refuse a vie.
  // Pas les autres postes (l'installation est l'affaire du proprietaire), ni la
  // plateforme, ni un restaurant coupe: il ne prend aucune commande, et la garde
  // de l'abonnement l'envoie payer.
  const mustFinishOnboarding =
    tenant.onboarding_completed === false &&
    !viaSuperAdmin &&
    !isPlatformOperator &&
    adminUser?.postes.includes('owner') === true &&
    tenantLockReason({
      is_active: tenant.is_active,
      suspended_at: tenant.suspended_at,
      subscription_status: displayedStatus,
    }) === null;

  // Fin d'essai sans abonnement: la carte reste visible 7 jours apres
  // `trial_ends_at` (decision produit du 2026-11-09, regle dans
  // lib/billing/storefront-access). Le bandeau de gel donne ce compte a
  // rebours: `null` hors lecture seule (restaurant qui sert, ou verrou d'une
  // autre cause, sans grace).
  const menuDaysLeft = await menuVisibleDaysLeftForTenant(tenant.id, tenant);

  // Fin d'essai pas encore gelee: la cuisine finit les commandes passees avant
  // `trial_ends_at` (decision produit du 2026-11-09). Ouvre la seule page
  // cuisine a `LockedSubscriptionRedirect`; chaque geste reste juge cote serveur.
  const kitchenMayFinish = await kitchenMayFinishForTenant(tenant.id, tenant);

  // Pas de ligne de membre: aucun poste, donc aucun droit (l'ancien repli sur
  // "administrateur" dessinait la navigation complete a un inconnu).
  const postes: Poste[] = adminUser?.postes ?? [];

  // Niveaux effectifs pour la navigation et tout l'ecran: la MEME resolution
  // que le serveur (reglage par personne, cumul des postes, reglages du
  // restaurant), pour cacher les liens que le membre ne peut pas ouvrir au
  // lieu de l'envoyer sur /unauthorized. Echec ferme si les reglages du
  // restaurant ne se lisent pas.
  const navLevels: PermissionLevels = adminUser
    ? await resolveMemberLevels(supabase, tenant.id, {
        postes,
        permission_overrides: adminUser.permission_overrides,
      })
    : NO_LEVELS;

  // Preferences d'affichage memorisees: le shell est dessine directement dans le
  // bon etat (barre repliee, theme), sans saut apres l'affichage.
  const cookieStore = await cookies();
  const initialSidebarCollapsed = parseSidebarCollapsed(cookieStore.get(SIDEBAR_COOKIE)?.value);
  const themeCookie = cookieStore.get(THEME_COOKIE)?.value;
  const initialDark = parseDarkTheme(themeCookie);
  const followsSystemTheme = themeFollowsSystem(themeCookie);

  // Moyens actives par le restaurant ET utilises dans son pays.
  const enabledMethods = tenant.enabled_payment_methods ?? DEFAULT_PAYMENT_METHODS;
  const tenantPaymentMethods = paymentMethodsForCountry(paymentCountryOf(tenant)).filter((id) =>
    enabledMethods.includes(id),
  );

  return (
    // Fuseau du RESTAURANT pour tout le tableau de bord (useTimeZone, useFormatter):
    // sans lui, chaque ecran affichait l'heure de l'appareil ou celle du serveur (D051).
    <NextIntlClientProvider timeZone={resolveTenantTimezone(tenant)}>
      <OnboardingGate tenantSlug={mustFinishOnboarding ? tenant.slug : null}>
        <div>
          <QueryProvider appVersion={APP_VERSION}>
            <SoundProvider
              tenantId={tenant.id}
              notificationSoundId={tenant.notification_sound_id ?? undefined}
            >
              {/* Au-dessus du shell: barre laterale, barre du bas, menu du compte et
              pages lisent tous les MEMES droits effectifs que le serveur. */}
              <PermissionsProvider postes={postes} levels={navLevels}>
                <PaymentMethodsProvider methods={tenantPaymentMethods}>
                  <AdminLayoutClient
                    isDevMode={false}
                    basePath={`/sites/${tenantSlug}/admin`}
                    navPermissions={navLevels}
                    tenant={{
                      name: tenant.name,
                      slug: tenant.slug,
                      logo_url: tenant.logo_url ?? undefined,
                      // Essai actif: tout est ouvert (offre Business). Le menu affiche
                      // "Essai" plutot que le plan choisi a l'inscription, qui ferait
                      // proposer de "debloquer" ce qui est deja ouvert.
                      subscription_plan: isTrialActive(
                        tenant.subscription_status as SubscriptionStatus | null,
                        tenant.trial_ends_at,
                      )
                        ? 'trial'
                        : (tenant.subscription_plan ?? undefined),
                      subscription_status: displayedStatus ?? undefined,
                      trial_ends_at: tenant.trial_ends_at ?? null,
                      establishment_type: tenant.establishment_type ?? undefined,
                      city: tenant.city ?? undefined,
                    }}
                    userName={adminUser?.name || user.email || ''}
                    userEmail={user.email ?? undefined}
                    userTenants={userTenants}
                    notifications={
                      <>
                        <SupportWhatsappButton />
                        <NotificationCenter tenantId={tenant.id} userId={adminUser?.user_id} />
                      </>
                    }
                    breadcrumbs={
                      <AdminBreadcrumbs
                        establishmentType={tenant.establishment_type ?? undefined}
                      />
                    }
                    statusBar={<OfflineIndicator />}
                    appVersion={APP_VERSION}
                    trialNotice={
                      isTrialActive(
                        tenant.subscription_status as SubscriptionStatus | null,
                        tenant.trial_ends_at,
                      ) ? (
                        <TrialNotice
                          tenantSlug={tenantSlug}
                          trialEndsAt={tenant.trial_ends_at ?? null}
                        />
                      ) : null
                    }
                    initialSidebarCollapsed={initialSidebarCollapsed}
                    initialDark={initialDark}
                    followsSystemTheme={followsSystemTheme}
                  >
                    <OutboxIdentity userId={adminUser?.user_id} tenantId={tenant.id} />
                    <OrderReadyAlert tenantId={tenant.id} adminUserId={adminUser?.id} />
                    <CommandPalette establishmentType={tenant.establishment_type ?? undefined} />
                    <ShortcutsProvider basePath={`/sites/${tenantSlug}/admin`}>
                      <AdminIdleWrapper
                        idleTimeoutMinutes={tenant.idle_timeout_minutes ?? null}
                        screenLockMode={tenant.screen_lock_mode ?? 'overlay'}
                        tenantName={tenant.name}
                      >
                        <SubscriptionProvider
                          tenant={
                            tenant
                              ? {
                                  subscription_plan: tenant.subscription_plan,
                                  subscription_status: displayedStatus,
                                  trial_ends_at: tenant.trial_ends_at,
                                }
                              : null
                          }
                          tenantSlug={tenantSlug}
                        >
                          {/* Hors du wrapper: doit tourner sur TOUTES les routes, caisse et cuisine comprises. */}
                          <LockedSubscriptionRedirect
                            tenantSlug={tenantSlug}
                            kitchenMayFinish={kitchenMayFinish}
                          />
                          <AdminContentWrapper
                            chrome={
                              <SubscriptionBanners
                                tenantSlug={tenantSlug}
                                menuDaysLeft={menuDaysLeft}
                                cardPaymentOpen={isCardPaymentOpen()}
                              />
                            }
                          >
                            {children}
                          </AdminContentWrapper>
                        </SubscriptionProvider>
                      </AdminIdleWrapper>
                    </ShortcutsProvider>
                  </AdminLayoutClient>
                </PaymentMethodsProvider>
              </PermissionsProvider>
            </SoundProvider>
          </QueryProvider>
        </div>
      </OnboardingGate>
    </NextIntlClientProvider>
  );
}
