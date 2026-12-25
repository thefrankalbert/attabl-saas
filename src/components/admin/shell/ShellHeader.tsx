'use client';

import { Moon02Icon, Search01Icon, SidebarLeftIcon, Sun03Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useSidebar } from '@/components/ui/sidebar';
import { TopbarSearch } from '../topbar/TopbarSearch';
import { HeaderDateFilter } from './HeaderDateFilter';
import { UpdateAvailableBanner } from '../UpdateAvailableBanner';
import { useNavLabels } from '@/hooks/useNavLabels';
import { usePermissions } from '@/hooks/usePermissions';
import { initialsOf } from '@/lib/initials';
import { cn } from '@/lib/utils';

interface ShellHeaderProps {
  onToggleSidebar: () => void;
  isDark: boolean;
  /** Le bouton de theme n'apparait que s'il est fourni (le shell le place dans la barre laterale). */
  onToggleTheme?: () => void;
  /** Page title node (breadcrumbs / current page label) */
  title?: React.ReactNode;
  /** Type d'etablissement: le libelle du tableau de bord suit le metier. */
  establishmentType?: string;
  /** Nom et logo du restaurant: visibles ici quand la barre laterale ne les montre pas (mobile, barre repliee). */
  tenantName?: string;
  tenantLogoUrl?: string;
  notifications?: React.ReactNode;
  trialNotice?: React.ReactNode;
  appVersion?: string;
}

export function ShellHeader({
  onToggleSidebar,
  isDark,
  onToggleTheme,
  title,
  establishmentType,
  tenantName,
  tenantLogoUrl,
  notifications,
  trialNotice,
  appVersion,
}: ShellHeaderProps) {
  // Etat lu du cookie cote serveur: meme rendu serveur et client. Le mobile se
  // gere en CSS (md:hidden), sans attendre le JS, donc sans saut au chargement.
  const collapsed = useSidebar().state === 'collapsed';
  const t = useTranslations('common');
  const tShortcuts = useTranslations('shortcuts');
  // Le selecteur de periode n'agit que sur le tableau de bord: affiche sur les
  // autres pages, il promettait un filtre sans effet (audit d'equipe du
  // 2026-11-27, dashboard N2). Tableau de bord = `/sites/<slug>/admin` ou
  // `/admin` sur le sous-domaine.
  const pathname = usePathname();
  const onDashboard = /^(\/sites\/[^/]+)?\/admin\/?$/.test(pathname);
  const { itemLabel } = useNavLabels(establishmentType);
  // Lot 2 : sans `reports.money`, seule la journee en cours est lisible. Le
  // selecteur promettrait "Hier" ou "30 jours" a qui la base ne les rend pas.
  const canPickPeriod = usePermissions().can('reports.money');

  return (
    <header className="group/header flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] px-4">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onToggleSidebar}
        aria-label={tShortcuts('toggleSidebar')}
        className="h-7 w-7 rounded-[0.625rem] text-[var(--foreground)] hover:bg-[var(--accent)] md:hidden"
      >
        <HugeiconsIcon icon={SidebarLeftIcon} size={16} strokeWidth={1.5} />
      </Button>
      <Separator orientation="vertical" className="mx-1 h-4 max-[359px]:hidden md:hidden" />
      <div
        className={cn(
          // Mobile: tout l'espace libre (les icones de droite ne rapetissent pas).
          // Des md: jusqu'a 70 % pour qu'un fil d'Ariane profond ne soit pas coupe.
          'flex min-w-0 flex-1 items-center gap-2 md:pr-2 lg:max-w-[70%] lg:flex-none lg:shrink',
        )}
      >
        {tenantName ? (
          <Avatar
            className={cn(
              'size-6 shrink-0 rounded-md max-[359px]:hidden',
              // Telephone avec l'avis de mise a jour: la pastille cede sa place au nom.
              'max-sm:group-has-[[data-maj]>button]/header:hidden',
              // Idem avec le bouton d'aide WhatsApp.
              'max-sm:group-has-[[data-aide]]/header:hidden',
              !collapsed && 'md:hidden',
            )}
          >
            {tenantLogoUrl ? (
              <AvatarImage src={tenantLogoUrl} alt="" className="object-cover" />
            ) : null}
            <AvatarFallback className="rounded-md bg-primary text-[10px] font-semibold text-primary-foreground">
              {initialsOf(tenantName)}
            </AvatarFallback>
          </Avatar>
        ) : null}
        <div className="flex min-w-0 flex-col md:flex-row md:items-center md:gap-2">
          {tenantName ? (
            <span
              data-troncature-voulue=""
              title={tenantName}
              className={cn(
                'truncate text-sm font-semibold leading-tight text-[var(--foreground)]',
                !collapsed && 'md:hidden',
              )}
            >
              {tenantName}
            </span>
          ) : null}
          <div
            className={cn(
              'min-w-0 truncate font-medium text-[var(--foreground)] md:text-sm',
              // Le titre garde sa largeur: c'est le nom du restaurant qui cede la place.
              tenantName
                ? 'max-w-full shrink-0 text-xs leading-tight text-muted-foreground md:text-[var(--foreground)]'
                : 'text-sm',
            )}
          >
            {onDashboard ? (
              <h1
                className={cn(
                  'truncate font-medium md:text-base',
                  tenantName ? 'text-xs' : 'text-base',
                )}
              >
                {itemLabel('navDashboard')}
              </h1>
            ) : (
              title
            )}
          </div>
        </div>
      </div>

      {/* Sous lg la recherche est le bouton-icone: la place revient au titre. */}
      <TopbarSearch className="md:hidden lg:inline-flex" />

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('aria.search')}
          onClick={() =>
            document.dispatchEvent(
              new KeyboardEvent('keydown', {
                key: 'k',
                metaKey: true,
                ctrlKey: true,
                bubbles: true,
              }),
            )
          }
          className="h-7 w-7 rounded-[0.625rem] text-[var(--foreground)] hover:bg-[var(--accent)] max-[359px]:group-has-[[data-maj]>button]/header:hidden lg:hidden"
        >
          <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
        </Button>
        {onDashboard && canPickPeriod && <HeaderDateFilter isDark={isDark} />}
        {/* Sans barre laterale a l'ecran (telephone), l'avis de nouvelle version est ici. */}
        {appVersion && (
          <div data-maj className="empty:hidden md:hidden [&>button]:mt-0 [&>button]:size-7">
            <UpdateAvailableBanner currentVersion={appVersion} collapsed />
          </div>
        )}
        {trialNotice}
        {notifications}
        {onToggleTheme && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleTheme}
            aria-label={t('aria.toggleTheme')}
            className="h-7 w-7 rounded-[0.625rem] text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
          >
            <HugeiconsIcon icon={isDark ? Sun03Icon : Moon02Icon} size={16} strokeWidth={1.5} />
          </Button>
        )}
      </div>
    </header>
  );
}
