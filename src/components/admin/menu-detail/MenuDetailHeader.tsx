'use client';

import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft02Icon,
  Book02Icon,
  Folder01Icon,
  Restaurant01Icon,
} from '@hugeicons/core-free-icons';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import type { MenuDetailVM } from './use-menu-detail';

interface Props {
  vm: MenuDetailVM;
}

export function MenuDetailHeader({ vm }: Props) {
  const {
    tenantSlug,
    t,
    menu,
    toggleMenuActive,
    canEdit,
    categories,
    totalCategories,
    getItemsForCategory,
  } = vm;

  // Le total des plats n'est fiable que si toutes les categories sont chargees (pas de pagination en cours).
  const itemTerms = useItemTermParams();
  const allLoaded = totalCategories === categories.length;
  const itemCount = categories.reduce((sum, cat) => sum + getItemsForCategory(cat.id).length, 0);

  return (
    <div className="shrink-0 mb-4 sm:mb-6 space-y-3">
      <Link
        href={`/sites/${tenantSlug}/admin/menus`}
        className="inline-flex items-center gap-1 text-sm text-app-text-secondary transition-colors hover:text-app-text"
      >
        <HugeiconsIcon icon={ArrowLeft02Icon} size={16} strokeWidth={1.5} />
        {t('breadcrumbMenus')}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <IconTile icon={Book02Icon} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-lg font-semibold text-app-text">{menu.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge variant={menu.is_active ? 'success' : 'muted'}>
              {menu.is_active ? t('active') : t('inactive')}
            </Badge>
            <Badge variant="outline" className="gap-1">
              <HugeiconsIcon icon={Folder01Icon} size={14} strokeWidth={1.5} />
              {t('categoryBadge', { count: totalCategories })}
            </Badge>
            {allLoaded && (
              <Badge variant="outline" className="gap-1">
                <HugeiconsIcon icon={Restaurant01Icon} size={14} strokeWidth={1.5} />
                {t('dishBadge', { count: itemCount, ...itemTerms })}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Label htmlFor="menu-active-switch" className="text-xs text-app-text-secondary">
            {menu.is_active ? t('active') : t('inactive')}
          </Label>
          <Switch
            id="menu-active-switch"
            checked={menu.is_active}
            onCheckedChange={toggleMenuActive}
            disabled={!canEdit}
            aria-label={t('activeSwitch', { name: menu.name })}
          />
        </div>
      </div>
    </div>
  );
}
