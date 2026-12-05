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

const SIDEBAR_STORAGE_KEY = 'attabl-sidebar-collapsed';
const THEME_STORAGE_KEY = 'attabl-admin-theme';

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
  breadcrumbs?: React.ReactNode;
  /** Bandeau d'etat (hors ligne, file d'envoi) entre la barre du haut et main: hors de la zone qui defile. */
  statusBar?: React.ReactNode;
  /** Effective permissions (3-level resolved) for hiding nav links the member cannot open */
  navPermissions?: PermissionLevels;
  /** Server-baked deploy sha (APP_VERSION), forwarded to ShellSidebar. */
  appVersion?: string;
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
  breadcrumbs,
  statusBar,
  navPermissions,
  appVersion,
}: AdminLayoutInnerProps) {
  const { isMobile, isTablet } = useDeviceContext();
  const commonT = useTranslations('common');
  const pathname = usePathname();
  const isHome = isAdminHome(pathname, basePath);
  const immersive = isImmersivePage(pathname);
  // Barre du bas seulement sous 768 px: au-dessus, la barre laterale (rail icone sur
  // tablette) fait la navigation, les deux ne doivent jamais s'afficher ensemble.
  const showBottomNav = isMobile && !isHome && !immersive;

  // Sidebar collapsed state - persisted to localStorage, respected across navigations
  // Use false as SSR default to avoid hydration mismatch, then sync from localStorage after mount
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => {
    let initial = false;
    try {
      const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (stored !== null) {
        initial = stored === 'true';
      } else {
        initial = window.innerWidth < 1024;
      }
    } catch {
      // localStorage unavailable
    }
    queueMicrotask(() => setSidebarCollapsed(initial));
  }, []);

  // Auto-collapse on tablet portrait, but only on initial mount / device change
  // NEVER auto-expand - user's explicit choice is always respected
  useEffect(() => {
    if (!isTablet || sidebarCollapsed) return;
    queueMicrotask(() => {
      setSidebarCollapsed(true);
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, 'true');
      } catch {
        // localStorage unavailable
      }
    });
    // Only run when device type changes (tablet vs desktop), not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: auto-collapse must fire only on device-type change; adding sidebarCollapsed would re-collapse and fight the user's explicit expand action (2026-06-18)
  }, [isTablet]);

  // Appele par le SidebarProvider (bouton, raccourci Cmd/Ctrl B). Sur les pages
  // immersives (caisse, cuisine) il n'y a pas de barre: on ignore et on ne
  // memorise rien, pour ne pas changer l'etat de la barre a l'insu de l'utilisateur.
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (immersive) return;
      const next = !open;
      setSidebarCollapsed(next);
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {}
    },
    [immersive],
  );

  // Admin-local light/dark theme. Independent of the convive (which stays
  // forced-light). The `dark` class is toggled on the .admin-shell root only,
  // so the oklch neutral tokens scoped under .admin-shell.dark take effect.
  // SSR default = light; synced from localStorage / system after mount.
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    let initial = false;
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      initial =
        stored !== null
          ? stored === 'dark'
          : window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      // localStorage / matchMedia unavailable
    }
    queueMicrotask(() => setIsDark(initial));
  }, []);

  const handleToggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {}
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
          breadcrumbs={breadcrumbs}
          notifications={notifications}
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
  breadcrumbs?: React.ReactNode;
  notifications?: React.ReactNode;
  statusBar?: React.ReactNode;
}

function ShellBody({
  children,
  immersive,
  isDark,
  isDevMode,
  showBottomNav,
  basePath,
  establishmentType,
  breadcrumbs,
  notifications,
  statusBar,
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
          notifications={notifications}
        />
      )}

      {statusBar}

      <main
        id="main-content"
        className={cn(
          'flex-1 min-h-0 overflow-y-auto flex flex-col',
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
  breadcrumbs?: React.ReactNode;
  statusBar?: React.ReactNode;
  navPermissions?: PermissionLevels;
  /** Server-baked deploy sha (APP_VERSION), forwarded to ShellSidebar. */
  appVersion?: string;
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
  breadcrumbs,
  statusBar,
  navPermissions,
  appVersion,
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
          breadcrumbs={breadcrumbs}
          statusBar={statusBar}
          navPermissions={navPermissions}
          appVersion={appVersion}
        >
          {children}
        </AdminLayoutInner>
      </SegmentFamilyProvider>
    </DeviceProvider>
  );
}
