'use client';

import { useState, useCallback, useId, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Folder01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
} from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useQueryClient } from '@tanstack/react-query';
import { useCategories } from '@/hooks/queries';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { logger } from '@/lib/logger';
import { revalidateMenuCache } from '@/lib/revalidate';
import RoleGuard from '@/components/admin/RoleGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { useItemTermParams } from '@/hooks/useItemTermParams';
import type { Category, Menu } from '@/types/admin.types';
import { actionDeleteCategory, actionReorderCategories } from '@/app/actions/categories';
import { ListPagination } from '@/components/admin/ListPagination';
import type { ServerListPagination } from '@/lib/pagination';
import type { CategoryWithCount } from '@/components/admin/categories/types';
import { SortableRow } from '@/components/admin/categories/CategorySortableRow';
import { CategoryDragPreview } from '@/components/admin/categories/CategoryDragPreview';
import { useAddItemToCategory } from '@/components/admin/items/useAddItemToCategory';
import { CategoryFormModal } from '@/components/admin/categories/CategoryFormModal';
import { CategoryDeleteDialog } from '@/components/admin/categories/CategoryDeleteDialog';
import { useCategoryForm } from '@/components/admin/categories/useCategoryForm';
import { moveCategory, isStaleOrder } from '@/components/admin/categories/reorder';

const LIST_PAGE_SIZE = 25;

interface CategoriesClientProps {
  tenantId: string;
  tenantSlug: string;
  initialCategories: Category[];
  /** Toutes les categories (la liste est paginee cote serveur), pour le formulaire d'ajout d'article. */
  allCategories: Category[];
  menus: Pick<Menu, 'id' | 'name'>[];
  serverListPagination?: ServerListPagination;
}

export default function CategoriesClient({
  tenantId,
  tenantSlug,
  initialCategories,
  allCategories,
  menus,
  serverListPagination,
}: CategoriesClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const dndId = useId();
  const t = useTranslations('categories');
  const itemTerms = useItemTermParams();
  // Page consultable avec `menu.view`; creer/modifier/supprimer = `menu.edit`.
  const canEdit = usePermissions().can('menu.edit');
  const tc = useTranslations('common');
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [listPage, setListPage] = useState(0);
  const useServerPagination = !!serverListPagination;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // @dnd-kit sensors
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor),
  );

  // TanStack Query for categories with item count
  const { data: queryCategories = initialCategories as CategoryWithCount[], isLoading } =
    useCategories(tenantId, { withItemCount: true, enabled: !useServerPagination });
  // Liste paginee cote serveur: la prop ne change qu'apres un rafraichissement.
  // Apres un deplacement reussi, l'ordre local la remplace jusqu'a l'arrivee de la nouvelle prop.
  const [serverCategories, setServerCategories] = useState(initialCategories);
  const [localOrder, setLocalOrder] = useState<CategoryWithCount[] | null>(null);
  const [pendingRefreshes, setPendingRefreshes] = useState(0);
  if (serverCategories !== initialCategories) {
    setServerCategories(initialCategories);
    // La garde ne vaut que tant qu'un AUTRE de mes rafraichissements est encore en vol:
    // la derniere reponse est toujours acceptee, meme si un autre admin a reordonne.
    if (
      localOrder &&
      pendingRefreshes > 1 &&
      isStaleOrder(initialCategories as CategoryWithCount[], localOrder)
    ) {
      setPendingRefreshes(pendingRefreshes - 1);
    } else {
      setLocalOrder(null);
      setPendingRefreshes(0);
    }
  }
  const categories = useServerPagination
    ? (localOrder ?? (initialCategories as CategoryWithCount[]))
    : queryCategories;
  const loading = !useServerPagination && isLoading && categories.length === 0;

  const pageSize = useServerPagination ? serverListPagination.pageSize : LIST_PAGE_SIZE;
  const totalCount = useServerPagination ? serverListPagination.total : categories.length;
  const maxPage = Math.max(0, Math.ceil(totalCount / pageSize) - 1);
  const effectivePage = useServerPagination
    ? Math.min(serverListPagination.page - 1, maxPage)
    : Math.min(listPage, maxPage);

  const pageCategories = useMemo(() => {
    if (useServerPagination) {
      return categories;
    }
    const start = effectivePage * LIST_PAGE_SIZE;
    return categories.slice(start, start + LIST_PAGE_SIZE);
  }, [categories, effectivePage, useServerPagination]);

  const handlePageChange = useCallback(
    (page: number) => {
      if (useServerPagination) {
        const params = new URLSearchParams();
        if (page > 0) {
          params.set('page', String(page + 1));
        }
        const qs = params.toString();
        router.push(qs ? `${pathname}?${qs}` : pathname);
        return;
      }
      setListPage(Math.max(0, Math.min(page, maxPage)));
    },
    [useServerPagination, router, pathname, maxPage],
  );

  const loadCategories = useCallback(() => {
    if (useServerPagination) {
      router.refresh();
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['categories', tenantId] });
  }, [queryClient, tenantId, useServerPagination, router]);

  const {
    showModal,
    setShowModal,
    editingCategory,
    saving,
    name,
    setName,
    nameEn,
    setNameEn,
    displayOrder,
    setDisplayOrder,
    preparationZone,
    setPreparationZone,
    isFeaturedOnHome,
    setIsFeaturedOnHome,
    menuId,
    setMenuId,
    isActive,
    setIsActive,
    iconName,
    setIconName,
    imageUrl,
    setImageUrl,
    openNewModal,
    openEditModal,
    handleSubmit,
  } = useCategoryForm({ tenantId, tenantSlug, menus, categories, loadCategories });
  const addItem = useAddItemToCategory({
    tenantId,
    tenantSlug,
    categories: allCategories,
    onSaved: loadCategories,
  });

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  }, []);

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      setActiveDragId(null);
      const { active, over } = event;

      if (!over || active.id === over.id) {
        return;
      }

      if (isReordering) return;

      const oldIndex = categories.findIndex((cat) => cat.id === active.id);
      const newIndex = categories.findIndex((cat) => cat.id === over.id);

      if (oldIndex === -1 || newIndex === -1) {
        return;
      }

      const previous = categories;
      const { reordered, updates } = moveCategory(categories, oldIndex, newIndex);

      // Optimistic update
      if (useServerPagination) {
        setLocalOrder(reordered);
      } else {
        queryClient.setQueryData(['categories', tenantId, true], reordered);
      }
      const rollback = () => {
        if (useServerPagination) {
          setLocalOrder(previous);
        } else {
          queryClient.setQueryData(['categories', tenantId, true], previous);
        }
      };

      // Persist to database
      setIsReordering(true);
      try {
        const result = await actionReorderCategories(tenantId, updates);
        if (result.error) {
          rollback();
          logger.error('Failed to reorder categories', result.error);
          toast({ title: tc('updateError'), variant: 'destructive' });
        } else {
          revalidateMenuCache(tenantSlug);
          if (useServerPagination) {
            setPendingRefreshes((n) => n + 1);
            router.refresh();
          }
        }
      } catch (err: unknown) {
        // Rollback on error
        rollback();
        logger.error('Failed to reorder categories', err);
        toast({ title: tc('updateError'), variant: 'destructive' });
      } finally {
        setIsReordering(false);
      }
    },
    [
      categories,
      tenantId,
      tenantSlug,
      queryClient,
      toast,
      tc,
      isReordering,
      useServerPagination,
      router,
    ],
  );

  const handleDelete = async (cat: CategoryWithCount) => {
    if (cat.items_count && cat.items_count > 0) {
      toast({
        title: t('categoryHasDishes', { count: cat.items_count, ...itemTerms }),
        variant: 'destructive',
      });
      return;
    }

    setDeleteTarget({ id: cat.id, name: cat.name });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const result = await actionDeleteCategory(tenantId, deleteTarget.id);
      if (result.error) {
        toast({ title: result.error, variant: 'destructive' });
        return;
      }
      toast({ title: t('categoryDeleted') });
      loadCategories();
      revalidateMenuCache(tenantSlug);
    } catch {
      toast({ title: tc('deleteError'), variant: 'destructive' });
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <RoleGuard permission="menu.view">
      <div className="h-full flex flex-col overflow-hidden">
        <div className="shrink-0 space-y-4">
          <AdminPageHeader
            title={t('title')}
            actions={
              canEdit ? (
                <Button
                  onClick={openNewModal}
                  variant="default"
                  size="sm"
                  aria-label={t('newCategory')}
                  className="ml-auto shrink-0"
                >
                  <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
                  <span className="hidden sm:inline">{t('newCategory')}</span>
                </Button>
              ) : undefined
            }
          />
        </div>

        <div className="flex-1 min-h-0 flex flex-col overflow-hidden mt-4 sm:mt-6">
          {loading ? (
            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide space-y-1">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-12 bg-app-card border-b border-app-border animate-pulse"
                />
              ))}
            </div>
          ) : categories.length > 0 ? (
            <>
              <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide rounded-xl border border-app-border bg-app-card">
                <DndContext
                  id={dndId}
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={pageCategories.map((cat) => cat.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {pageCategories.map((cat) => (
                      <SortableRow
                        key={cat.id}
                        cat={cat}
                        onEdit={openEditModal}
                        onDelete={handleDelete}
                        onAddItem={(c) => addItem.openFor(c.id)}
                      />
                    ))}
                  </SortableContext>
                  <DragOverlay>
                    {activeDragId
                      ? (() => {
                          const cat = categories.find((c) => c.id === activeDragId);
                          return cat ? <CategoryDragPreview cat={cat} /> : null;
                        })()
                      : null}
                  </DragOverlay>
                </DndContext>
              </div>
              <ListPagination
                page={effectivePage}
                pageSize={pageSize}
                totalCount={totalCount}
                onPageChange={handlePageChange}
              />
            </>
          ) : (
            <AdminEmptyState
              icon={Folder01Icon}
              title={t('noCategories')}
              description={t('noCategoriesDesc')}
              action={
                canEdit ? (
                  <Button onClick={openNewModal} variant="default">
                    {t('createCategory')}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>

        {addItem.modal}

        {/* Modal */}
        <CategoryFormModal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          editingCategory={editingCategory}
          categories={categories}
          menus={menus}
          saving={saving}
          name={name}
          setName={setName}
          nameEn={nameEn}
          setNameEn={setNameEn}
          displayOrder={displayOrder}
          setDisplayOrder={setDisplayOrder}
          preparationZone={preparationZone}
          setPreparationZone={setPreparationZone}
          isFeaturedOnHome={isFeaturedOnHome}
          setIsFeaturedOnHome={setIsFeaturedOnHome}
          menuId={menuId}
          setMenuId={setMenuId}
          isActive={isActive}
          setIsActive={setIsActive}
          iconName={iconName}
          setIconName={setIconName}
          imageUrl={imageUrl}
          setImageUrl={setImageUrl}
          onSubmit={handleSubmit}
        />

        {/* Delete confirmation dialog */}
        <CategoryDeleteDialog
          deleteTarget={deleteTarget}
          onOpenChange={(open: boolean) => !open && setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      </div>
    </RoleGuard>
  );
}
