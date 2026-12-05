'use client';

import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { NAV_GROUPS, bottomNavItemsFor } from '@/lib/layout/navigation-config';
import { isImmersivePage } from '@/lib/constants';
import { getHiddenNav } from '@/lib/segment-features';
import { useNavLabels } from '@/hooks/useNavLabels';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { usePermissions } from '@/hooks/usePermissions';

// --- Types ----------------------------------------------

interface AdminBottomNavProps {
  basePath: string;
  establishmentType?: string;
}

// --- Component ------------------------------------------

export function AdminBottomNav({ basePath, establishmentType }: AdminBottomNavProps) {
  const pathname = usePathname();
  const { postes, levels: permissions } = usePermissions();
  const t = useTranslations('sidebar');
  const { itemLabel, sectionLabel } = useNavLabels(establishmentType);

  // Hide bottom nav on immersive pages (KDS, POS) - they need full screen
  if (isImmersivePage(pathname)) return null;

  // Memes libelles que la barre laterale et la palette (useNavLabels): vocabulaire
  // du metier, "(KDS)"/"(POS)" retires, "Salle et service". Un onglet de 75 px ne
  // porte pas "Tableau de bord" ("Tableau de b..." en ellipsis): seul ecart, "Accueil".
  // Les groupes sans page propre portent le nom de leur section ("Carte", "Gestion").
  const resolveLabel = (titleKey: string) => {
    // Tab is ~72 px wide: "Tableau de bord" would be cut, so the short word stays here.
    if (titleKey === 'navDashboard') return t('navDashboardShort');
    if (titleKey === 'groupOrganization') return sectionLabel('carte');
    if (titleKey === 'groupAnalyse') return sectionLabel('gestion');
    return itemLabel(titleKey);
  };

  // Onglets candidats de ce membre (union de ses postes, voir bottomNavItemsFor)
  const itemIds = bottomNavItemsFor(postes);
  const { groupIds: hiddenGroupIds } = getHiddenNav(establishmentType);

  // Resolve each ID to its NavGroupConfig, filtering out segment-hidden groups,
  // then keep only what the member may open (same rule as the middleware): a
  // group link goes to its first OPENABLE sub-page, and a group with none is
  // dropped instead of leading to /unauthorized.
  const items = itemIds
    .filter((id) => !hiddenGroupIds.has(id))
    .map((id) => NAV_GROUPS.find((g) => g.id === id))
    .filter((g): g is (typeof NAV_GROUPS)[number] => g !== undefined)
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => canOpenAdminSubPath(item.path, permissions)),
    }))
    .filter((g) =>
      g.directPath !== undefined
        ? canOpenAdminSubPath(g.directPath, permissions)
        : g.items.length > 0,
    )
    // 5 onglets au plus, comptes APRES le filtre des droits: un onglet refuse
    // ne prend pas la place d'un onglet utile.
    .slice(0, 5);

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 bg-app-card border-t border-app-border transition-colors duration-200"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="flex items-center justify-around h-14">
        {items.map((group) => {
          const href =
            group.directPath !== undefined
              ? `${basePath}${group.directPath}`
              : group.items.length > 0
                ? `${basePath}${group.items[0].path}`
                : basePath;

          // Check if this nav item is active
          const isActive =
            group.directPath !== undefined
              ? group.directPath === ''
                ? pathname === basePath || pathname === `${basePath}/`
                : pathname.startsWith(`${basePath}${group.directPath}`)
              : group.items.some((item) => pathname.startsWith(`${basePath}${item.path}`));

          const Icon = group.icon;
          // A group with a single openable page is labelled by that page ("Mes ventes"),
          // not by the section name.
          const label =
            group.directPath === undefined && group.items.length === 1
              ? itemLabel(group.items[0].labelKey)
              : resolveLabel(group.titleKey);

          return (
            <Link
              key={group.id}
              href={href}
              prefetch={false}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 flex-1 h-full',
                'text-app-text-muted transition-colors duration-150',
                isActive && 'text-accent',
              )}
            >
              <HugeiconsIcon icon={Icon} size={20} strokeWidth={1.5} className="shrink-0" />
              <span
                className={cn(
                  // Deux lignes centrees plutot qu'une coupe en ellipsis: le libelle reste
                  // entier meme si une traduction ou une police est plus large.
                  'text-[11px] sm:text-xs leading-tight line-clamp-2 whitespace-normal break-words text-center max-w-[72px] sm:max-w-none',
                  isActive ? 'font-semibold' : 'font-medium',
                )}
              >
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
