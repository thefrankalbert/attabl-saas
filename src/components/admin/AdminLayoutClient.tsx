'use client';

import { BottomNavProvider } from '@/components/admin/bottom-nav-context';
import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { DeviceProvider, useDeviceContext } from '@/contexts/DeviceContext';
import { SegmentFamilyProvider } from '@/contexts/SegmentFamilyContext';
import { ShellHeader } from './shell/ShellHeader';
import { AdminBottomNav } from './AdminBottomNav';
import { InstallPrompt } from '@/components/shared/InstallPrompt';
import { ShellSidebar } from './shell/ShellSidebar';
import { SettingsDialog, type SettingsTab } from './shell/SettingsDialog';
import { cn } from '@/lib/utils';
import { usePathname } from 'next/navigation';
import { SidebarInset, SidebarProvider, useSidebar } from '@/components/ui/sidebar';
import { isAdminHome, isImmersivePage } from '@/lib/constants';
import type { PermissionLevels } from '@/lib/permissions';
import type { TenantSwitchOption } from '@/types/tenant-switch.types';
import { MEDIA_QUERIES } from '@/lib/layout/breakpoints';
import {
  LEGACY_SIDEBAR_STORAGE_KEY,
  LEGACY_THEME_STORAGE_KEY,
  SIDEBAR_COOKIE,
  THEME_COOKIE,
  writeShellPref,
} from '@/lib/admin-shell-prefs';

// --- Inner Layout ---------------------------------------

interface AdminLayoutInnerProps {
  children: React.ReactNode;
  isDevMode: boolean;
  basePath: string;
  tenant: {
    name: string;
    slug: string;
    logo_url?: string;
    subscription_plan?: string;
    subscription_status?: string;
    trial_ends_at?: string | null;
    establishment_type?: string;
    city?: string;
  };
  userName?: string;
  userEmail?: string;
  userTenants?: TenantSwitchOption[];
  notifications?: React.ReactNode;
  trialNotice?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  /** Bandeau d'etat (hors ligne, file d'envoi) entre la barre du haut et main: hors de la zone qui defile. */
  statusBar?: React.ReactNode;
  /** Effective permissions (3-level resolved) for hiding nav links the member cannot open */
  navPermissions?: PermissionLevels;
  /** Server-baked deploy sha (APP_VERSION), forwarded to ShellSidebar. */
  appVersion?: string;
  /** Barre repliee lue par le serveur dans le cookie (undefined: aucun choix memorise). */
  initialSidebarCollapsed?: boolean;
  /** Theme sombre lu par le serveur dans le cookie (undefined: rien de memorise). */
  initialDark?: boolean;
  /** Aucun choix explicite de theme: on suit le systeme (recontrole a chaque visite). */
  followsSystemTheme?: boolean;
}

function AdminLayoutInner({
  children,
  isDevMode,
  basePath,
  tenant,
  userName,
  userEmail,
  userTenants,
  notifications,
  trialNotice,
  breadcrumbs,
  statusBar,
  navPermissions,
  appVersion,
  initialSidebarCollapsed,
  initialDark,
  followsSystemTheme = true,
}: AdminLayoutInnerProps) {
  const { isMobile } = useDeviceContext();
  const commonT = useTranslations('common');
  const pathname = usePathname();
  const isHome = isAdminHome(pathname, basePath);
  const immersive = isImmersivePage(pathname);
  // Barre du bas seulement sous 768 px: au-dessus, la barre laterale (rail icone sur
  // tablette) fait la navigation, les deux ne doivent jamais s'afficher ensemble.
  const showBottomNav = isMobile && !isHome && !immersive;

  // Barre repliee: le serveur la dessine deja dans l'etat memorise (cookie), donc
  // rien ne bouge a l'affichage. Sans choix memorise (premiere visite sur cet
  // appareil), on decide une fois apres le montage: ancien choix localStorage s'il
  // existe, sinon repliee sous 1024 px, et on le memorise pour les visites suivantes.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed ?? false);
  useEffect(() => {
    if (initialSidebarCollapsed !== undefined) return;
    let initial = window.innerWidth < 1024;
    try {
      const stored = localStorage.getItem(LEGACY_SIDEBAR_STORAGE_KEY);
      if (stored !== null) initial = stored === 'true';
      localStorage.removeItem(LEGACY_SIDEBAR_STORAGE_KEY);
    } catch {
      // localStorage indisponible: decision par la largeur
    }
    writeShellPref(SIDEBAR_COOKIE, String(initial));
    queueMicrotask(() => setSidebarCollapsed(initial));
  }, [initialSidebarCollapsed]);

  // Passage en largeur tablette (rotation, fenetre redimensionnee): on replie.
  // Jamais de depliage automatique: le choix explicite de l'utilisateur prime.
  useEffect(() => {
    const mql = window.matchMedia(MEDIA_QUERIES.tablet);
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) return;
      setSidebarCollapsed(true);
      writeShellPref(SIDEBAR_COOKIE, 'true');
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // Appele par le SidebarProvider (bouton, raccourci Cmd/Ctrl B). Sur les pages
  // immersives (caisse, cuisine) il n'y a pas de barre: on ignore et on ne
  // memorise rien, pour ne pas changer l'etat de la barre a l'insu de l'utilisateur.
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (immersive) return;
      const next = !open;
      setSidebarCollapsed(next);
      writeShellPref(SIDEBAR_COOKIE, String(next));
    },
    [immersive],
  );

  // Admin-local light/dark theme. Independent of the convive (which stays
  // forced-light). The `dark` class is toggled on the .admin-shell root only,
  // so the oklch neutral tokens scoped under .admin-shell.dark take effect.
  // Le serveur lit le cookie: pas d'eclair clair avant le sombre. Sans choix
  // explicite, le cookie garde la preference du systeme relevee a la visite
  // precedente; on la recontrole ici et on ne corrige que si elle a change.
  // Premiere visite (aucun cookie): ancien choix localStorage s'il existe.
  const [isDark, setIsDark] = useState(initialDark ?? false);
  useEffect(() => {
    let legacy: string | null = null;
    try {
      legacy = initialDark === undefined ? localStorage.getItem(LEGACY_THEME_STORAGE_KEY) : null;
      localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
    } catch {
      // localStorage indisponible
    }
    if (legacy === 'dark' || legacy === 'light') {
      writeShellPref(THEME_COOKIE, legacy);
      queueMicrotask(() => setIsDark(legacy === 'dark'));
      return;
    }
    if (!followsSystemTheme) return;
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    writeShellPref(THEME_COOKIE, systemDark ? 'system-dark' : 'system-light');
    if (systemDark !== initialDark) queueMicrotask(() => setIsDark(systemDark));
  }, [initialDark, followsSystemTheme]);

  const handleToggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      // Revenir au theme de l'appareil = le suivre de nouveau (pas de choix fige).
      const matchesSystem = window.matchMedia('(prefers-color-scheme: dark)').matches === next;
      const value = next ? 'dark' : 'light';
      writeShellPref(THEME_COOKIE, matchesSystem ? `system-${value}` : value);
      return next;
    });
  }, []);

  // Settings hub dialog (opened from the sidebar Parametres entry + account menu)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('compte');
  const openSettings = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  return (
    <SidebarProvider
      open={!sidebarCollapsed}
      onOpenChange={handleOpenChange}
      shortcutDisabled={immersive}
      className={cn(
        'admin-shell h-dvh min-h-0 overflow-hidden bg-sidebar transition-colors duration-200',
        isDark && 'dark',
      )}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:top-2 focus:left-2 focus:rounded-md focus:bg-[var(--card)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        {commonT('skipToContent')}
      </a>

      {!immersive && (
        <ShellSidebar
          basePath={basePath}
          tenant={tenant}
          userName={userName}
          userEmail={userEmail}
          userTenants={userTenants}
          onOpenSettings={openSettings}
          navPermissions={navPermissions}
          appVersion={appVersion}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
        />
      )}

      {/* Inset panel. Explicit height (the wrapper does not stretch it), minus the
          0.5rem margins top and bottom, matching Dashboard.html calc(100svh-16px). */}
      <SidebarInset className="m-2 h-[calc(100dvh-1rem)] min-h-0 min-w-0 overflow-hidden rounded-xl border border-[var(--border)] shadow-[0_1px_3px_0_rgb(0_0_0/0.06),0_1px_2px_-1px_rgb(0_0_0/0.06)]">
        <ShellBody
          immersive={immersive}
          isDark={isDark}
          isDevMode={isDevMode}
          showBottomNav={showBottomNav}
          basePath={basePath}
          establishmentType={tenant.establishment_type}
          tenantName={tenant.name}
          tenantLogoUrl={tenant.logo_url}
          breadcrumbs={breadcrumbs}
          notifications={notifications}
          trialNotice={trialNotice}
          appVersion={appVersion}
          statusBar={statusBar}
        >
          {children}
        </ShellBody>
      </SidebarInset>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
        basePath={basePath}
        userName={userName}
        userEmail={userEmail}
        tenant={tenant}
        isDark={isDark}
      />
    </SidebarProvider>
  );
}

// --- Inset content (header, status bar, the single scroller, bottom nav) ---

interface ShellBodyProps {
  children: React.ReactNode;
  immersive: boolean;
  isDark: boolean;
  isDevMode: boolean;
  showBottomNav: boolean;
  basePath: string;
  establishmentType?: string;
  tenantName?: string;
  tenantLogoUrl?: string;
  breadcrumbs?: React.ReactNode;
  notifications?: React.ReactNode;
  trialNotice?: React.ReactNode;
  statusBar?: React.ReactNode;
  appVersion?: string;
}

function ShellBody({
  children,
  immersive,
  isDark,
  isDevMode,
  showBottomNav,
  basePath,
  establishmentType,
  tenantName,
  tenantLogoUrl,
  breadcrumbs,
  notifications,
  trialNotice,
  statusBar,
  appVersion,
}: ShellBodyProps) {
  const { toggleSidebar } = useSidebar();

  return (
    <>
      {!immersive && (
        <ShellHeader
          onToggleSidebar={toggleSidebar}
          isDark={isDark}
          title={breadcrumbs}
          establishmentType={establishmentType}
          tenantName={tenantName}
          tenantLogoUrl={tenantLogoUrl}
          notifications={notifications}
          trialNotice={trialNotice}
          appVersion={appVersion}
        />
      )}

      {statusBar}

      <main
        id="main-content"
        className={cn(
          'flex-1 min-h-0 overflow-y-auto flex flex-col',
          // Windows always draws the bar: keep it thin, without a track.
          '[scrollbar-width:thin] [scrollbar-color:var(--app-border)_transparent]',
          isDevMode && 'pt-6',
          // No bottom padding here for the mobile bottom nav: a page taller than
          // the screen overflows its height-bounded wrapper, and the scroll
          // container's padding does not follow that overflow, so the last rows
          // slid under the nav. AdminContentWrapper ends its content with a
          // nav-height spacer instead, driven by THIS showBottomNav through
          // BottomNavProvider so both always agree.
        )}
      >
        <div className="flex-1 min-h-0 flex flex-col w-full">
          <BottomNavProvider value={showBottomNav}>{children}</BottomNavProvider>
        </div>
      </main>

      {showBottomNav && (
        <AdminBottomNav basePath={basePath} establishmentType={establishmentType} />
      )}

      {/* Not on immersive POS/KDS (a floating card must not overlay the full-
          screen till/kitchen UI). Offset above the fixed bottom-nav (h-14) when
          it shows so the two fixed elements never overlap (rule 5). */}
      {!immersive && (
        <InstallPrompt
          className={
            showBottomNav ? 'bottom-[calc(3.5rem+1rem+env(safe-area-inset-bottom,0px))]' : undefined
          }
          label="Installer ATTABL sur cette tablette - marche même sans réseau."
        />
      )}
    </>
  );
}

// --- Wrapper (provides device context) ------------------

interface AdminLayoutClientProps {
  children: React.ReactNode;
  isDevMode: boolean;
  basePath: string;
  tenant: {
    name: string;
    slug: string;
    logo_url?: string;
    subscription_plan?: string;
    subscription_status?: string;
    trial_ends_at?: string | null;
    establishment_type?: string;
    city?: string;
  };
  userName?: string;
  userEmail?: string;
  userTenants?: TenantSwitchOption[];
  notifications?: React.ReactNode;
  trialNotice?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  statusBar?: React.ReactNode;
  navPermissions?: PermissionLevels;
  /** Server-baked deploy sha (APP_VERSION), forwarded to ShellSidebar. */
  appVersion?: string;
  initialSidebarCollapsed?: boolean;
  initialDark?: boolean;
  followsSystemTheme?: boolean;
}

export function AdminLayoutClient({
  children,
  isDevMode,
  basePath,
  tenant,
  userName,
  userEmail,
  userTenants,
  notifications,
  trialNotice,
  breadcrumbs,
  statusBar,
  navPermissions,
  appVersion,
  initialSidebarCollapsed,
  initialDark,
  followsSystemTheme,
}: AdminLayoutClientProps) {
  return (
    <DeviceProvider>
      <SegmentFamilyProvider establishmentType={tenant.establishment_type}>
        <AdminLayoutInner
          isDevMode={isDevMode}
          basePath={basePath}
          tenant={tenant}
          userName={userName}
          userEmail={userEmail}
          userTenants={userTenants}
          notifications={notifications}
          trialNotice={trialNotice}
          breadcrumbs={breadcrumbs}
          statusBar={statusBar}
          navPermissions={navPermissions}
          appVersion={appVersion}
          initialSidebarCollapsed={initialSidebarCollapsed}
          initialDark={initialDark}
          followsSystemTheme={followsSystemTheme}
        >
          {children}
        </AdminLayoutInner>
      </SegmentFamilyProvider>
    </DeviceProvider>
  );
}
