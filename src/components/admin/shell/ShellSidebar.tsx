'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { SidebarLeftIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { useNavLabels } from '@/hooks/useNavLabels';
import { getHiddenNav } from '@/lib/segment-features';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import type { PermissionLevels } from '@/lib/permissions';
import { UpdateAvailableBanner } from '@/components/admin/UpdateAvailableBanner';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar';
import type { SettingsTab } from './SettingsDialog';
import type { TenantSwitchOption } from '@/types/tenant-switch.types';
import {
  SHELL_NAV_SECTIONS,
  activeNavPath,
  buildVisibleNav,
  sectionLeaves,
  type ShellNavItem,
} from './shell-nav';
import { ShellBrandSwitcher } from './ShellBrandSwitcher';
import { ShellAccountMenu } from './ShellAccountMenu';
import { SidebarPlanCard } from './SidebarPlanCard';
import { SidebarCta } from './SidebarCta';
import { FolderEntry } from './FolderEntry';
import { CollapsedFolderFlyout } from './CollapsedFolderFlyout';
import { HelpEntry, SettingsEntry, ThemeToggle } from './SidebarExtras';

// --- Types ----------------------------------------------

interface ShellSidebarProps {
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
  /** Opens the settings hub dialog on the given tab (Reglages + account menu) */
  onOpenSettings?: (tab: SettingsTab) => void;
  /**
   * Effective permissions (3-level resolved server-side). Nav items whose route
   * requires a permission the member lacks are hidden. Absent = show everything
   * (fail-open on the UI only; the middleware + actions still enforce access).
   */
  navPermissions?: PermissionLevels;
  /** Server-baked deploy sha, forwarded to the update-available row in the footer. */
  appVersion?: string;
  /** Theme state of the admin shell (the switch lives in the footer). */
  isDark?: boolean;
  onToggleTheme?: () => void;
}

const ICON_STROKE = 1.5;

const Ico = ({ icon, size = 16 }: { icon: IconSvgElement; size?: number }) => (
  <HugeiconsIcon icon={icon} size={size} strokeWidth={ICON_STROKE} />
);

/** Cle `settings.*` du type d'etablissement (le sous-titre de la marque, sans ville). */
const ESTABLISHMENT_TYPE_KEYS: Record<string, string> = {
  restaurant: 'typeRestaurant',
  hotel: 'typeHotel',
  bar: 'typeBar',
  cafe: 'typeCafe',
  fastfood: 'typeFastfood',
  retail: 'typeRetail',
  boutique: 'typeBoutique',
  pharmacy: 'typePharmacy',
  salon: 'typeSalon',
  other: 'typeOther',
};

// --- Component ------------------------------------------

export function ShellSidebar({
  basePath,
  tenant,
  userName,
  userEmail,
  userTenants = [],
  onOpenSettings,
  navPermissions,
  appVersion,
  isDark = false,
  onToggleTheme,
}: ShellSidebarProps) {
  const pathname = usePathname();
  const t = useTranslations('sidebar');
  const tShortcuts = useTranslations('shortcuts');
  const tSettings = useTranslations('settings');
  const { state, isMobile, toggleSidebar, setOpenMobile } = useSidebar();
  // Mode icone: seulement sur ordinateur et tablette (le tiroir mobile est toujours deploye).
  const collapsed = state === 'collapsed' && !isMobile;

  // Le tiroir mobile se ferme quand on change de page (un lien a ete touche).
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);

  // Libelles partages avec la palette et la barre du bas (une destination, un mot).
  const { itemLabel, sectionLabel, folderLabel } = useNavLabels(tenant.establishment_type);
  const leafLabel = (item: ShellNavItem, inFolder: boolean) =>
    inFolder && item.path === '/orders' ? t('navOrdersAll') : itemLabel(item.labelKey);
  // "En cours" n'est pas une page: c'est la liste des commandes filtree par
  // l'adresse (`?status=active`, lu par OrdersClient). Les donnees du menu
  // restent une page = un lien; seul l'affichage du dossier ajoute ce raccourci.
  const ordersInProgress = useSearchParams()?.get('status') === 'active';
  const folderLinks = (children: ShellNavItem[]) =>
    children.flatMap((child) => {
      const active = child.path === activePath;
      if (child.path !== '/orders') {
        return [
          {
            key: child.path,
            href: child.path,
            icon: child.icon,
            label: leafLabel(child, true),
            active,
          },
        ];
      }
      return [
        {
          key: child.path,
          href: child.path,
          icon: child.icon,
          label: leafLabel(child, true),
          active: active && !ordersInProgress,
        },
        {
          key: `${child.path}?status=active`,
          href: `${child.path}?status=active`,
          icon: child.icon,
          label: t('navOrdersInProgress'),
          active: active && ordersInProgress,
        },
      ];
    });

  // Segment + permission visibility (same rules as the former flat list).
  const { groupIds: hiddenGroupIds, itemPaths: hiddenItemPaths } = getHiddenNav(
    tenant.establishment_type,
  );
  const sections = buildVisibleNav(SHELL_NAV_SECTIONS, {
    hiddenGroupIds,
    hiddenItemPaths,
    levels: navPermissions,
  });
  const activePath = activeNavPath(pathname, basePath, sectionLeaves(sections));

  const initials =
    (userName || tenant.name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('') || 'AB';

  // Sous le nom du restaurant: sa ville, sinon son type d'etablissement.
  const typeKey = ESTABLISHMENT_TYPE_KEYS[tenant.establishment_type ?? ''];
  const brandSubtitle = tenant.city || (typeKey ? tSettings(typeKey) : undefined);

  // Il n'existe aucun plan gratuit: sans plan enregistre, c'est Starter
  // (meme repli que getEffectivePlan).
  const plan = tenant.subscription_plan || 'starter';
  const planRaw = plan.toUpperCase();
  const planName =
    plan === 'trial' ? t('planTrial') : plan.charAt(0).toUpperCase() + plan.slice(1).toLowerCase();

  const canOpen = (subPath: string) =>
    !navPermissions || canOpenAdminSubPath(subPath, navPermissions);

  // Libelle d'un bouton: le garde-fou des libelles coupes (journey 09) ne tolere
  // la troncature qu'en mode icone, ou le texte est volontairement masque.
  const labelProps: Record<string, string> = collapsed ? { 'data-troncature-voulue': '' } : {};

  const renderLeaf = (item: ShellNavItem) => {
    const text = leafLabel(item, false);
    return (
      <SidebarMenuItem key={item.path || 'home'}>
        <SidebarMenuButton asChild isActive={item.path === activePath} tooltip={text}>
          <Link
            href={`${basePath}${item.path}`}
            // Every admin route is force-dynamic and runs an auth + permission
            // resolution server-side. Default prefetch eagerly renders all ~15
            // sidebar targets in the background (a burst of getUser + admin_users +
            // poste_permissions round-trips) which saturates slow connections and
            // can time out the page the user actually clicked. Load on click.
            prefetch={false}
          >
            <Ico icon={item.icon} />
            <span {...labelProps}>{text}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar
      variant="inset"
      collapsible="icon"
      mobileTitle={t('mobileMenuTitle')}
      mobileDescription={t('mobileMenuDesc')}
      mobileContentClassName={cn('admin-shell', isDark && 'dark')}
    >
      <SidebarHeader>
        {/* Ordre du DOM = ordre visuel (focus clavier): marque, puis bouton de repli. */}
        <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
          <div className={cn('min-w-0 flex-1', collapsed && 'w-full flex-none')}>
            <ShellBrandSwitcher
              tenantName={tenant.name}
              tenantSlug={tenant.slug}
              logoUrl={tenant.logo_url}
              subtitle={brandSubtitle}
              userTenants={userTenants}
              collapsed={collapsed}
            />
          </div>
          {!isMobile && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label={tShortcuts('toggleSidebar')}
              className="size-7 shrink-0 text-muted-foreground"
            >
              <Ico icon={SidebarLeftIcon} />
            </Button>
          )}
        </div>

        {/* La caisse n'est offerte qu'a qui peut l'ouvrir (le cuisinier ne le peut pas). */}
        {canOpen('/pos') && <SidebarCta basePath={basePath} labelProps={labelProps} />}
      </SidebarHeader>

      {/* Ecrans peu hauts (portable 1280x800, tablette 1024x768): le menu debordait de
          4 a 36 px et "Support" etait coupe. Espacements resserres sous 860 px de haut,
          entrees un peu plus basses sous 760 px; au-dela, la liste defile normalement. */}
      <SidebarContent className="[@media(max-height:860px)]:[&_[data-sidebar=group]]:py-1 [@media(max-height:860px)]:[&_[data-sidebar=group-label]]:h-6 [@media(max-height:860px)]:[&_[data-sidebar=menu]]:gap-0.5 [@media(max-height:760px)]:[&_[data-sidebar=menu-button]]:h-7">
        {sections.map((section) => (
          <SidebarGroup key={section.id}>
            <SidebarGroupLabel className="uppercase tracking-wider">
              {sectionLabel(section.id)}
            </SidebarGroupLabel>
            <SidebarMenu>
              {section.entries.map((entry) => {
                if (entry.kind === 'link') return renderLeaf(entry.item);

                if (entry.kind === 'folder') {
                  const label = folderLabel(entry);
                  const containsActive = entry.children.some((c) => c.path === activePath);
                  return collapsed ? (
                    <CollapsedFolderFlyout
                      key={entry.id}
                      icon={entry.icon}
                      label={label}
                      isActive={containsActive}
                      basePath={basePath}
                      isDark={isDark}
                      labelProps={labelProps}
                      items={folderLinks(entry.children).map((l) => ({
                        path: l.href,
                        icon: l.icon,
                        label: l.label,
                      }))}
                    />
                  ) : (
                    <FolderEntry
                      key={entry.id}
                      icon={entry.icon}
                      label={label}
                      containsActive={containsActive}
                    >
                      <SidebarMenuSub>
                        {folderLinks(entry.children).map((l) => (
                          <SidebarMenuSubItem key={l.key}>
                            <SidebarMenuSubButton asChild isActive={l.active}>
                              <Link href={`${basePath}${l.href}`} prefetch={false}>
                                <span>{l.label}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </FolderEntry>
                  );
                }

                if (entry.kind === 'settings') {
                  if (!onOpenSettings && !canOpen('/settings')) return null;
                  return (
                    <SettingsEntry
                      key="settings"
                      label={t(entry.labelKey)}
                      icon={entry.icon}
                      basePath={basePath}
                      onOpenSettings={onOpenSettings}
                      labelProps={labelProps}
                    />
                  );
                }

                return (
                  <HelpEntry
                    key="help"
                    label={t(entry.labelKey)}
                    icon={entry.icon}
                    href={`${basePath}${entry.path}`}
                    isActive={pathname === `${basePath}${entry.path}`}
                    labelProps={labelProps}
                  />
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        {onToggleTheme && (
          <ThemeToggle
            isDark={isDark}
            collapsed={collapsed}
            onToggleTheme={onToggleTheme}
            labelProps={labelProps}
          />
        )}

        {/* L'offre "Passer au Pro" mene a /subscription: cachee a qui ne peut
            pas l'ouvrir (le personnel, par defaut). */}
        {canOpen('/subscription') && (
          <SidebarPlanCard
            basePath={basePath}
            planName={planName}
            planRaw={planRaw}
            trialEndsAt={tenant.trial_ends_at}
          />
        )}
        <ShellAccountMenu
          basePath={basePath}
          tenantSlug={tenant.slug}
          userName={userName}
          userEmail={userEmail}
          initials={initials}
          planName={planName}
          planRaw={planRaw}
          collapsed={collapsed}
          onOpenSettings={onOpenSettings}
        />

        {/* New-version pill - discreet, just under the account block */}
        {appVersion && <UpdateAvailableBanner currentVersion={appVersion} collapsed={collapsed} />}
      </SidebarFooter>
    </Sidebar>
  );
}
