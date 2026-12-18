'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import AdminModal from '@/components/admin/AdminModal';
import ImageUpload from '@/components/shared/ImageUpload';
import type { MenuDetailVM } from './use-menu-detail';

interface Props {
  vm: MenuDetailVM;
}

export function ItemEditModal({ vm }: Props) {
  const {
    t,
    editingItem,
    setEditingItem,
    handleItemSubmit,
    itemFormName,
    setItemFormName,
    itemFormDescription,
    setItemFormDescription,
    itemFormPrice,
    setItemFormPrice,
    itemFormImageUrl,
    setItemFormImageUrl,
    itemFormAvailable,
    setItemFormAvailable,
    savingItem,
  } = vm;

  return (
    <AdminModal
      isOpen={!!editingItem}
      onClose={() => setEditingItem(null)}
      title={t('editItemTitle')}
    >
      {editingItem && (
        <form onSubmit={handleItemSubmit} className="space-y-6">
          <FieldGroup>
            <Row label={t('itemName')} htmlFor="item-name">
              <Input
                id="item-name"
                value={itemFormName}
                onChange={(e) => setItemFormName(e.target.value)}
                required
              />
            </Row>
            <Field>
              <FieldLabel htmlFor="item-desc">{t('itemDescription')}</FieldLabel>
              <Textarea
                id="item-desc"
                value={itemFormDescription}
                onChange={(e) => setItemFormDescription(e.target.value)}
                rows={3}
              />
            </Field>
            <Row label={t('itemPrice')} htmlFor="item-price">
              <Input
                id="item-price"
                type="number"
                className="w-32"
                value={itemFormPrice}
                onChange={(e) =>
                  setItemFormPrice(e.target.value === '' ? '' : Number(e.target.value))
                }
                min={0}
              />
            </Row>
            <Field>
              <FieldLabel>{t('itemPhoto')}</FieldLabel>
              <ImageUpload
                value={itemFormImageUrl}
                onChange={(url) => setItemFormImageUrl(url)}
                onRemove={() => setItemFormImageUrl('')}
                bucket="menu-items"
              />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="item-available">
                  {t('itemAvailableSwitch', { name: itemFormName || editingItem.name })}
                </FieldLabel>
              </FieldContent>
              <Switch
                id="item-available"
                checked={itemFormAvailable}
                onCheckedChange={setItemFormAvailable}
              />
            </Field>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setEditingItem(null)}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={savingItem}>
              {savingItem && (
                <HugeiconsIcon
                  size={16}
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  className="animate-spin"
                />
              )}
              {t('update')}
            </Button>
          </DialogFooter>
        </form>
      )}
    </AdminModal>
  );
}
