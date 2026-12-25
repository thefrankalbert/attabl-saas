'use client';

import { useCallback, useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Book02Icon,
  Delete02Icon,
  DragDropVerticalIcon,
  Folder01Icon,
  LinkSquare02Icon,
  PencilEdit02Icon,
  PlusSignIcon,
  Search01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { usePermissions } from '@/hooks/usePermissions';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { buildMenuCardCounts, buildMenuCardPreview } from '@/lib/menus/menu-card-preview';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import { cn } from '@/lib/utils';
import type { Menu } from '@/types/admin.types';
import { ListPagination } from '@/components/admin/ListPagination';

const LIST_PAGE_SIZE = 25;

// --- Types ----------------------------------------------

interface MenusTableProps {
  tenantSlug: string;
  menus: Menu[];
  searchQuery: string;
  onClearSearch: () => void;
  loading: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (menuId: string) => void;
  onEdit: (menu: Menu) => void;
  onDelete: (menu: Menu) => void;
  onToggle: (menu: Menu) => void;
  onAddChild: (parentId: string) => void;
  onReorder: (from: number, to: number) => void;
  onCreateFirst: () => void;
}

interface MenuCardProps {
  menu: Menu;
  tenantSlug: string;
  isSelected: boolean;
  onToggleSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
  onAddChild: () => void;
}

// --- MenuCard Component ---------------------------------

function MenuCard({
  menu,
  tenantSlug,
  isSelected,
  onToggleSelect,
  onEdit,
  onDelete,
  onToggle,
  onAddChild,
}: MenuCardProps) {
  const t = useTranslations('menus');
  const tc = useTranslations('common');
  const itemTerms = useItemTermParams();
  // Lecture seule sans `menu.edit`: on ouvre la carte, on ne la modifie pas.
  const canEdit = usePermissions().can('menu.edit');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: menu.id, disabled: !canEdit });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
    zIndex: isDragging ? 10 : undefined,
  };

  const preview = buildMenuCardPreview(menu);
  const counts = buildMenuCardCounts(menu);
  const detailHref = `/sites/${tenantSlug}/admin/menus/${menu.id}`;

  return (
    <Card
      ref={setNodeRef}
      style={style}
      className={cn('flex min-w-0 flex-col gap-3 p-4', isDragging && 'shadow-sm')}
    >
      <div className="flex items-start gap-3">
        {menu.image_url ? (
          <Image
            src={menu.image_url}
            alt=""
            width={40}
            height={40}
            className="size-10 shrink-0 rounded-lg border border-app-border object-cover"
          />
        ) : (
          <IconTile icon={Book02Icon} />
        )}
        <div className="min-w-0 flex-1">
          <Link
            href={detailHref}
            title={t('viewMenu')}
            className="block break-words text-sm font-semibold text-app-text hover:underline"
          >
            {menu.name}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge variant={menu.is_active ? 'success' : 'muted'}>
              {menu.is_active ? t('active') : t('inactive')}
            </Badge>
            {preview.total > 0 && (
              <Badge variant="outline" className="gap-1">
                <HugeiconsIcon icon={Folder01Icon} size={14} strokeWidth={1.5} />
                {t('subMenuCount', { count: preview.total })}
              </Badge>
            )}
            {counts.categories > 0 && (
              <Badge variant="outline">{t('categoryBadge', { count: counts.categories })}</Badge>
            )}
            {counts.categories > 0 && (
              <Badge variant="outline">
                {t('dishBadge', { count: counts.dishes, ...itemTerms })}
              </Badge>
            )}
            {menu.venue?.name && (
              <Badge variant="outline" className="gap-1">
                <HugeiconsIcon icon={Store01Icon} size={14} strokeWidth={1.5} />
                {menu.venue.name}
              </Badge>
            )}
          </div>
        </div>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Checkbox
              aria-label={`${t('select')} ${menu.name}`}
              checked={isSelected}
              onCheckedChange={() => onToggleSelect()}
              className="cursor-pointer"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              ref={setActivatorNodeRef}
              className="size-6 cursor-grab touch-none active:cursor-grabbing"
              aria-label={tc('aria.dragToReorder')}
              {...attributes}
              {...listeners}
            >
              <HugeiconsIcon
                icon={DragDropVerticalIcon}
                size={16}
                strokeWidth={1.5}
                className="text-app-text-muted"
              />
            </Button>
          </div>
        )}
      </div>

      {preview.total > 0 && (
        <p className="truncate text-xs text-app-text-muted">
          {preview.names.join(', ')}
          {preview.hidden > 0 ? ` +${preview.hidden}` : ''}
        </p>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-app-border pt-3">
        {canEdit && (
          <Switch
            checked={menu.is_active}
            onCheckedChange={onToggle}
            aria-label={t('activeSwitch', { name: menu.name })}
            title={menu.is_active ? t('active') : t('inactive')}
          />
        )}
        <Button asChild variant="outline" size="sm">
          <Link href={detailHref} title={t('viewMenu')}>
            <HugeiconsIcon icon={LinkSquare02Icon} size={16} strokeWidth={1.5} />
            {t('viewMenu')}
          </Link>
        </Button>
        {canEdit && (
          <>
            <div className="ml-auto flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                onClick={onEdit}
                title={t('editMenuTitle')}
                aria-label={t('editMenuTitle')}
              >
                <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.5} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onAddChild}
                title={t('addSubMenu')}
                aria-label={t('addSubMenu')}
              >
                <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onDelete}
                title={tc('delete')}
                aria-label={tc('delete')}
                className="text-status-error hover:bg-status-error-bg hover:text-status-error"
              >
                <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// --- MenusTable Component -------------------------------

export default function MenusTable({
  tenantSlug,
  menus,
  searchQuery,
  onClearSearch,
  loading,
  selectedIds,
  onToggleSelect,
  onEdit,
  onDelete,
  onToggle,
  onAddChild,
  onReorder,
  onCreateFirst,
}: MenusTableProps) {
  const t = useTranslations('menus');
  const tc = useTranslations('common');
  const canEdit = usePermissions().can('menu.edit');
  const dndId = useId();

  // @dnd-kit sensors
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor),
  );

  // Filter menus by search query, preserving display_order
  const allFilteredMenus = useMemo(() => {
    if (!searchQuery) return menus;
    const q = searchQuery.toLowerCase();
    return menus.filter((m) => m.name.toLowerCase().includes(q));
  }, [menus, searchQuery]);

  const [listPage, setListPage] = useState(0);
  const maxPage = Math.max(0, Math.ceil(allFilteredMenus.length / LIST_PAGE_SIZE) - 1);
  const effectivePage = Math.min(listPage, maxPage);

  const pageMenus = useMemo(() => {
    const start = effectivePage * LIST_PAGE_SIZE;
    return allFilteredMenus.slice(start, start + LIST_PAGE_SIZE);
  }, [allFilteredMenus, effectivePage]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;

      if (!over || active.id === over.id) {
        return;
      }

      const oldIndex = menus.findIndex((m) => m.id === active.id);
      const newIndex = menus.findIndex((m) => m.id === over.id);

      if (oldIndex === -1 || newIndex === -1) {
        return;
      }

      onReorder(oldIndex, newIndex);
    },
    [menus, onReorder],
  );

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      {/* Loading state */}
      {loading && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      )}

      {/* Single SortableContext for all menus -- flat grid */}
      {allFilteredMenus.length > 0 && (
        <>
          <SortableContext items={pageMenus.map((m) => m.id)} strategy={rectSortingStrategy}>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {pageMenus.map((menu) => (
                <MenuCard
                  key={menu.id}
                  menu={menu}
                  tenantSlug={tenantSlug}
                  isSelected={selectedIds.has(menu.id)}
                  onToggleSelect={() => onToggleSelect(menu.id)}
                  onEdit={() => onEdit(menu)}
                  onDelete={() => onDelete(menu)}
                  onToggle={() => onToggle(menu)}
                  onAddChild={() => onAddChild(menu.id)}
                />
              ))}
            </div>
          </SortableContext>
          <ListPagination
            page={effectivePage}
            pageSize={LIST_PAGE_SIZE}
            totalCount={allFilteredMenus.length}
            onPageChange={setListPage}
          />
        </>
      )}

      {/* Recherche sans resultat */}
      {menus.length > 0 && allFilteredMenus.length === 0 && !loading && (
        <AdminEmptyState
          icon={Search01Icon}
          title={tc('noResults')}
          action={
            <Button variant="outline" size="sm" onClick={onClearSearch}>
              {tc('clear')}
            </Button>
          }
        />
      )}

      {/* Empty state */}
      {menus.length === 0 && !loading && (
        <AdminEmptyState
          icon={Book02Icon}
          title={t('noMenus')}
          description={t('noMenusDesc')}
          action={
            canEdit ? (
              <Button onClick={onCreateFirst} variant="default">
                {t('createMenu')}
              </Button>
            ) : undefined
          }
        />
      )}
    </DndContext>
  );
}
