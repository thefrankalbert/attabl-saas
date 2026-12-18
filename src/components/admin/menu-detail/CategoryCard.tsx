'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  Delete02Icon,
  Folder01Icon,
  PencilEdit02Icon,
  ViewIcon,
  ViewOffSlashIcon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionCard } from '@/components/admin/shared/SectionCard';
import { AddItemToCategoryButton } from '@/components/admin/items/AddItemToCategoryButton';
import { cn } from '@/lib/utils';
import type { Category } from '@/types/admin.types';
import type { MenuDetailVM } from './use-menu-detail';
import { MenuItemRow } from './MenuItemRow';

interface Props {
  vm: MenuDetailVM;
  cat: Category;
}

export function CategoryCard({ vm, cat }: Props) {
  const tc = useTranslations('common');
  const itemTerms = useItemTermParams();
  const {
    t,
    expandedCategories,
    setExpandedCategories,
    toggleCategoryActive,
    openEditCategoryModal,
    handleDeleteCategory,
    getItemsForCategory,
    canEdit,
    addItem,
  } = vm;

  const catItems = getItemsForCategory(cat.id);
  const isCatActive = cat.is_active ?? true;
  const isExpanded = expandedCategories.has(cat.id);
  const showItems = isExpanded && catItems.length > 0;
  const toggleExpanded = () =>
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat.id)) next.delete(cat.id);
      else next.add(cat.id);
      return next;
    });

  return (
    <SectionCard
      icon={Folder01Icon}
      title={
        <Button
          variant="ghost"
          onClick={toggleExpanded}
          aria-expanded={isExpanded}
          className="h-auto min-w-0 p-0 text-left text-base font-semibold text-app-text whitespace-normal break-words hover:bg-transparent"
        >
          {cat.name}
        </Button>
      }
      className={cn(!isCatActive && 'opacity-50')}
      contentClassName={showItems ? 'pt-3' : 'p-0 pb-6'}
      action={
        // Boutons de 36 px: badge + cinq actions tiennent sur une ligne a 375 px.
        <div className="flex flex-wrap items-center justify-end gap-0.5 [&_button]:size-9">
          <Badge variant="muted" className="whitespace-nowrap">
            {t('dishBadge', { count: catItems.length, ...itemTerms })}
          </Badge>
          {canEdit && (
            <>
              <AddItemToCategoryButton
                categoryName={cat.name}
                onClick={() => addItem.openFor(cat.id)}
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => toggleCategoryActive(cat)}
                title={isCatActive ? t('categoryVisible') : t('categoryHidden')}
                aria-label={isCatActive ? t('categoryVisible') : t('categoryHidden')}
              >
                <HugeiconsIcon
                  icon={isCatActive ? ViewIcon : ViewOffSlashIcon}
                  size={16}
                  strokeWidth={1.5}
                />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => openEditCategoryModal(cat)}
                aria-label={tc('edit')}
                title={tc('edit')}
              >
                <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleDeleteCategory(cat)}
                aria-label={tc('delete')}
                title={tc('delete')}
                className="text-status-error hover:bg-status-error-bg hover:text-status-error"
              >
                <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleExpanded}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? t('collapseCategory') : t('expandCategory')}
            title={isExpanded ? t('collapseCategory') : t('expandCategory')}
          >
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              size={16}
              strokeWidth={1.5}
              className={cn(
                'transition-transform duration-200 motion-reduce:transition-none',
                !isExpanded && '-rotate-90',
              )}
            />
          </Button>
        </div>
      }
    >
      {showItems ? (
        <div className="space-y-1">
          {catItems.map((item) => (
            <MenuItemRow key={item.id} vm={vm} item={item} />
          ))}
        </div>
      ) : null}
    </SectionCard>
  );
}
