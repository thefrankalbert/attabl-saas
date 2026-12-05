'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowRight01Icon,
  PlusSignIcon,
  SlidersHorizontalIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from '@/components/ui/command';
import { usePermissions } from '@/hooks/usePermissions';
import { useNavLabels } from '@/hooks/useNavLabels';
import { NAV_GROUPS } from '@/lib/layout/navigation-config';
import { shellSectionOfPath } from '@/components/admin/shell/shell-nav';
import { canOpenAdminSubPath } from '@/lib/auth/admin-route-permissions';
import { MENU_WITH_PRICE } from '@/lib/admin-roles';

interface CommandPaletteProps {
  /** Type d'etablissement: les libelles suivent le vocabulaire du metier, comme la barre laterale. */
  establishmentType?: string;
}

export function CommandPalette({ establishmentType }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const params = useParams();
  const t = useTranslations('sidebar');
  const tc = useTranslations('commandPalette');
  const { itemLabel, sectionLabel } = useNavLabels(establishmentType);
  const { levels: permissions, can } = usePermissions();

  const site = params?.site as string | undefined;
  const basePath = site ? `/sites/${site}/admin` : '/admin';

  // Keyboard shortcut: Cmd+K / Ctrl+K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // A link is listed only if the member may open its route: same rule as the
  // middleware, read from the same effective permissions (owner overrides
  // included), so no entry ends on /unauthorized.
  const isVisible = useCallback(
    (subPath: string) => canOpenAdminSubPath(subPath, permissions),
    [permissions],
  );

  // Build flat list of navigation items from NAV_GROUPS
  const navItems = useMemo(() => {
    const items: { label: string; path: string; icon: IconSvgElement; group: string }[] = [];

    for (const group of NAV_GROUPS) {
      if (group.directPath !== undefined && isVisible(group.directPath)) {
        // Direct link group (Dashboard, Orders, POS, Kitchen, Service)
        items.push({
          label: itemLabel(group.titleKey),
          path: `${basePath}${group.directPath}`,
          icon: group.icon,
          group: sectionLabel(shellSectionOfPath(group.directPath)),
        });
      }

      // Sub-items
      for (const item of group.items) {
        if (!isVisible(item.path)) continue;
        items.push({
          label: itemLabel(item.labelKey),
          path: `${basePath}${item.path}`,
          icon: item.icon,
          group: sectionLabel(shellSectionOfPath(item.path)),
        });
      }
    }

    // Always add Settings and Users if permitted
    if (isVisible('/settings')) {
      items.push({
        label: t('navSettingsShort'),
        path: `${basePath}/settings`,
        icon: SlidersHorizontalIcon,
        group: sectionLabel('gestion'),
      });
    }
    if (isVisible('/users')) {
      items.push({
        label: tc('users'),
        path: `${basePath}/users`,
        icon: UserGroupIcon,
        group: sectionLabel('gestion'),
      });
    }

    return items;
  }, [basePath, isVisible, t, tc, itemLabel, sectionLabel]);

  // Quick actions
  const quickActions = useMemo(() => {
    const actions: { label: string; path: string; icon: IconSvgElement }[] = [];

    // Each quick action needs the permission its server action enforces, not
    // just the right to open the page.
    if (can('orders.take')) {
      actions.push({ label: tc('newOrder'), path: `${basePath}/pos`, icon: PlusSignIcon });
    }
    if (can(MENU_WITH_PRICE)) {
      actions.push({
        label: tc('addDish'),
        path: `${basePath}/items?action=add`,
        icon: PlusSignIcon,
      });
    }
    if (can('team.manage')) {
      actions.push({
        label: tc('inviteUser'),
        path: `${basePath}/users?action=invite`,
        icon: PlusSignIcon,
      });
    }

    return actions;
  }, [basePath, can, tc]);

  const runCommand = useCallback(
    (path: string) => {
      setOpen(false);
      router.push(path);
    },
    [router],
  );

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder={tc('placeholder')} />
      <CommandList>
        <CommandEmpty>{tc('noResults')}</CommandEmpty>

        {quickActions.length > 0 && (
          <CommandGroup heading={tc('quickActions')}>
            {quickActions.map((action) => (
              <CommandItem key={action.path} onSelect={() => runCommand(action.path)}>
                <HugeiconsIcon
                  icon={action.icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-2 text-app-text-secondary"
                />
                <span>{action.label}</span>
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  size={12}
                  strokeWidth={1.5}
                  className="ml-auto text-app-text-muted"
                />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        <CommandSeparator />

        {/* Group navigation items by their group label */}
        {/* Pas d'Object.groupBy : il exige Safari 17.4, le projet supporte Safari 16.4 (iPhone 8 et X restent sur iOS 16). */}
        {Object.entries(
          navItems.reduce<Record<string, typeof navItems>>((acc, item) => {
            (acc[item.group] ??= []).push(item);
            return acc;
          }, {}),
        ).map(([group, items]) => (
          <CommandGroup key={group} heading={group}>
            {items.map((item) => (
              <CommandItem key={item.path} onSelect={() => runCommand(item.path)}>
                <HugeiconsIcon
                  icon={item.icon}
                  size={16}
                  strokeWidth={1.5}
                  className="mr-2 text-app-text-secondary"
                />
                <span>{item.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
