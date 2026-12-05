'use client';

import { Moon02Icon, Search01Icon, SidebarLeftIcon, Sun03Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { TopbarSearch } from '../topbar/TopbarSearch';
import { HeaderDateFilter } from './HeaderDateFilter';
import { useNavLabels } from '@/hooks/useNavLabels';
import { usePermissions } from '@/hooks/usePermissions';

interface ShellHeaderProps {
  onToggleSidebar: () => void;
  isDark: boolean;
  /** Le bouton de theme n'apparait que s'il est fourni (le shell le place dans la barre laterale). */
  onToggleTheme?: () => void;
  /** Page title node (breadcrumbs / current page label) */
  title?: React.ReactNode;
  /** Type d'etablissement: le libelle du tableau de bord suit le metier. */
  establishmentType?: string;
  notifications?: React.ReactNode;
}

export function ShellHeader({
  onToggleSidebar,
  isDark,
  onToggleTheme,
  title,
  establishmentType,
  notifications,
}: ShellHeaderProps) {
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
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] px-4">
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
      <Separator orientation="vertical" className="mx-1 h-4 md:hidden" />
      <div className="min-w-0 max-w-[45%] shrink truncate pr-2 text-sm font-medium text-[var(--foreground)] md:max-w-[40%]">
        {onDashboard ? (
          <h1 className="truncate text-base font-medium">{itemLabel('navDashboard')}</h1>
        ) : (
          title
        )}
      </div>

      <TopbarSearch />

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
          className="h-7 w-7 rounded-[0.625rem] text-[var(--foreground)] hover:bg-[var(--accent)] md:hidden"
        >
          <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
        </Button>
        {onDashboard && canPickPeriod && <HeaderDateFilter isDark={isDark} />}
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
