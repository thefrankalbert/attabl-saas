'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Delete02Icon,
  DragDropVerticalIcon,
  DrinkIcon,
  PencilEdit02Icon,
  Restaurant01Icon,
  ShuffleIcon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { AddItemToCategoryButton } from '@/components/admin/items/AddItemToCategoryButton';
import type { CategoryWithCount } from './types';

interface SortableRowProps {
  cat: CategoryWithCount;
  onEdit: (cat: CategoryWithCount) => void;
  onDelete: (cat: CategoryWithCount) => void;
  onAddItem: (cat: CategoryWithCount) => void;
}

export function SortableRow({ cat, onEdit, onDelete, onAddItem }: SortableRowProps) {
  const tc = useTranslations('common');
  const t = useTranslations('categories');
  const itemTerms = useItemTermParams();
  // Lecture seule sans `menu.edit`: ni deplacement, ni modification, ni suppression.
  const canEdit = usePermissions().can('menu.edit');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: cat.id, disabled: !canEdit });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center gap-3 px-4 py-3 border-b border-app-border hover:bg-app-bg/50 transition-colors group',
        isDragging && 'bg-app-bg shadow-sm',
      )}
    >
      {canEdit && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          ref={setActivatorNodeRef}
          className="touch-none cursor-grab active:cursor-grabbing focus:outline-none p-1 -m-1 h-auto w-auto rounded hover:bg-app-bg transition-colors"
          aria-label={tc('aria.dragToReorder')}
          {...attributes}
          {...listeners}
        >
          <HugeiconsIcon
            size={16}
            icon={DragDropVerticalIcon}
            strokeWidth={1.5}
            className="text-app-text-muted"
          />
        </Button>
      )}
      {/* Sous 640 px, les pastilles passent sous le nom: sinon le nom tombait a 30 px. */}
      <div className="flex flex-1 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="basis-full break-words font-medium text-app-text text-sm sm:basis-0 sm:flex-1 sm:min-w-0">
          {cat.name}
        </p>
        {cat.preparation_zone && cat.preparation_zone !== 'kitchen' && (
          <Badge variant="outline" className="shrink-0 gap-1">
            <HugeiconsIcon
              size={14}
              icon={cat.preparation_zone === 'bar' ? DrinkIcon : ShuffleIcon}
              strokeWidth={1.5}
            />
            {cat.preparation_zone === 'bar' ? t('zoneBar') : t('zoneBoth')}
          </Badge>
        )}
        <Badge variant="muted" className="shrink-0 gap-1 tabular-nums">
          <HugeiconsIcon size={14} icon={Restaurant01Icon} strokeWidth={1.5} />
          {t('dishCount', { count: cat.items_count || 0, ...itemTerms })}
        </Badge>
      </div>
      {canEdit && (
        <div className="flex items-center gap-1 shrink-0">
          <AddItemToCategoryButton categoryName={cat.name} onClick={() => onAddItem(cat)} />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onEdit(cat)}
            aria-label={tc('edit')}
            title={tc('edit')}
            className="size-9 p-0"
          >
            <HugeiconsIcon size={16} icon={PencilEdit02Icon} strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDelete(cat)}
            aria-label={tc('delete')}
            title={tc('delete')}
            className="size-9 p-0 text-status-error hover:bg-status-error-bg hover:text-status-error"
          >
            <HugeiconsIcon size={16} icon={Delete02Icon} strokeWidth={1.5} />
          </Button>
        </div>
      )}
    </div>
  );
}
