import { HugeiconsIcon } from '@hugeicons/react';
import { DragDropVerticalIcon, Restaurant01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import type { CategoryWithCount } from './types';

/** Ligne fantome affichee sous le doigt pendant le deplacement d'une categorie. */
export function CategoryDragPreview({ cat }: { cat: CategoryWithCount }) {
  const t = useTranslations('categories');
  const itemTerms = useItemTermParams();
  return (
    <div className="flex items-center gap-4 px-4 py-3 bg-app-bg border-b border-accent shadow-sm">
      <HugeiconsIcon
        size={16}
        icon={DragDropVerticalIcon}
        strokeWidth={1.5}
        className="text-app-text-secondary"
      />
      <div className="flex-1 min-w-0">
        <p className="font-medium text-app-text text-sm">{cat.name}</p>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-app-text-secondary">
        <HugeiconsIcon size={14} icon={Restaurant01Icon} strokeWidth={1.5} />
        <span className="font-medium">
          {t('dishCount', { count: cat.items_count || 0, ...itemTerms })}
        </span>
      </div>
    </div>
  );
}
