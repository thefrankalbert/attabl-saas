'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Folder01Icon,
  FolderAddIcon,
  Loading03Icon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { ListPagination } from '@/components/admin/ListPagination';
import type { MenuDetailVM } from './use-menu-detail';
import { CategoryCard } from './CategoryCard';

interface Props {
  vm: MenuDetailVM;
}

export function CategoryList({ vm }: Props) {
  const {
    t,
    categories,
    availableCategories,
    showAssignDropdown,
    setShowAssignDropdown,
    assigningCategory,
    handleAssignCategory,
    openNewCategoryModal,
    isRefreshing,
    effectiveCategoryPage,
    pageSize,
    totalCategories,
    handleCategoryPageChange,
    canEdit,
  } = vm;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
      {/* Categories section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-app-text flex items-center gap-2">
            <HugeiconsIcon
              size={16}
              icon={Folder01Icon}
              strokeWidth={1.5}
              className="text-app-text-muted"
            />
            {t('categoriesCount', { count: categories.length })}
          </h2>
          <div className="flex items-center gap-2">
            {canEdit && availableCategories.length > 0 && (
              <DropdownMenu open={showAssignDropdown} onOpenChange={setShowAssignDropdown}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    disabled={assigningCategory}
                  >
                    {assigningCategory ? (
                      <HugeiconsIcon
                        size={16}
                        icon={Loading03Icon}
                        strokeWidth={1.5}
                        className="animate-spin"
                      />
                    ) : (
                      <HugeiconsIcon size={16} icon={FolderAddIcon} strokeWidth={1.5} />
                    )}
                    {t('assignExisting')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-60 w-64 overflow-y-auto">
                  {availableCategories.map((cat) => (
                    <DropdownMenuItem key={cat.id} onSelect={() => handleAssignCategory(cat)}>
                      {cat.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canEdit && (
              <Button onClick={openNewCategoryModal} size="sm" className="gap-2">
                <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} /> {t('newCategory')}
              </Button>
            )}
          </div>
        </div>

        {isRefreshing ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : categories.length > 0 ? (
          <div className="space-y-4">
            {categories.map((cat) => (
              <CategoryCard key={cat.id} vm={vm} cat={cat} />
            ))}
            <ListPagination
              page={effectiveCategoryPage}
              pageSize={pageSize}
              totalCount={totalCategories}
              onPageChange={handleCategoryPageChange}
            />
          </div>
        ) : (
          <AdminEmptyState
            icon={Folder01Icon}
            title={t('noCategoriesInMenu')}
            description={t('noCategoriesInMenuDesc')}
            action={
              canEdit ? (
                <Button onClick={openNewCategoryModal}>{t('createCategory')}</Button>
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
