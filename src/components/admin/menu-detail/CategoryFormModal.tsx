'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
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
      <form onSubmit={handleCategorySubmit} className="space-y-6">
        <FieldGroup>
          <Row label={t('categoryNameFr')} htmlFor="cat-name">
            <Input
              id="cat-name"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder={t('nameFrPlaceholder')}
              maxLength={CATEGORY_NAME_MAX}
              required
            />
          </Row>
          <Row label={t('categoryDisplayOrder')} htmlFor="cat-order">
            <Input
              id="cat-order"
              type="number"
              className="w-28"
              value={catOrder}
              onChange={(e) => setCatOrder(e.target.value === '' ? '' : Number(e.target.value))}
              min={0}
            />
          </Row>
        </FieldGroup>
        <DialogFooter className="gap-2 sm:gap-0">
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
        </DialogFooter>
      </form>
    </AdminModal>
  );
}
