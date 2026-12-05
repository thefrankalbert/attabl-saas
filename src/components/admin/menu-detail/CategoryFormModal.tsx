'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AdminModal from '@/components/admin/AdminModal';
import type { MenuDetailVM } from './use-menu-detail';
import { CATEGORY_NAME_MAX } from '@/lib/validations/category.schema';

interface Props {
  vm: MenuDetailVM;
}

export function CategoryFormModal({ vm }: Props) {
  const {
    t,
    showCategoryModal,
    setShowCategoryModal,
    editingCategory,
    handleCategorySubmit,
    catName,
    setCatName,
    catOrder,
    setCatOrder,
    savingCategory,
  } = vm;

  return (
    <AdminModal
      isOpen={showCategoryModal}
      onClose={() => setShowCategoryModal(false)}
      title={editingCategory ? t('editCategoryTitle') : t('newCategoryTitle')}
    >
      <form onSubmit={handleCategorySubmit} className="space-y-4 pt-2">
        <div className="space-y-2">
          <Label htmlFor="cat-name">{t('categoryNameFr')}</Label>
          <Input
            id="cat-name"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder={t('nameFrPlaceholder')}
            maxLength={CATEGORY_NAME_MAX}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cat-order">{t('categoryDisplayOrder')}</Label>
          <Input
            id="cat-order"
            type="number"
            className="w-28"
            value={catOrder}
            onChange={(e) => setCatOrder(e.target.value === '' ? '' : Number(e.target.value))}
            min={0}
          />
        </div>
        <div className="flex justify-end gap-3 pt-4 border-t border-app-border">
          <Button type="button" variant="outline" onClick={() => setShowCategoryModal(false)}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={savingCategory}>
            {savingCategory && (
              <HugeiconsIcon
                size={16}
                icon={Loading03Icon}
                strokeWidth={1.5}
                className="animate-spin"
              />
            )}
            {editingCategory ? t('update') : t('create')}
          </Button>
        </div>
      </form>
    </AdminModal>
  );
}
