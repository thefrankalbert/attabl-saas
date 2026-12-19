'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import AdminModal from '@/components/admin/AdminModal';
import ImageUpload from '@/components/shared/ImageUpload';
import { usePendingPhotoGuard } from '@/components/shared/pending-image-upload';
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
  const photoPending = usePendingPhotoGuard();

  return (
    <AdminModal
      isOpen={!!editingItem}
      onClose={() => setEditingItem(null)}
      title={t('editItemTitle')}
    >
      {editingItem && (
        <form
          onSubmit={(e) => {
            if (photoPending()) {
              e.preventDefault();
              return;
            }
            handleItemSubmit(e);
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="item-name">{t('itemName')}</Label>
            <Input
              id="item-name"
              value={itemFormName}
              onChange={(e) => setItemFormName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="item-desc">{t('itemDescription')}</Label>
            <Textarea
              id="item-desc"
              value={itemFormDescription}
              onChange={(e) => setItemFormDescription(e.target.value)}
              rows={3}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="item-price">{t('itemPrice')}</Label>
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
          </div>
          <div className="space-y-2">
            <Label>{t('itemPhoto')}</Label>
            <ImageUpload
              value={itemFormImageUrl}
              onChange={(url) => setItemFormImageUrl(url)}
              onRemove={() => setItemFormImageUrl('')}
              bucket="menu-items"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="item-available">
              {t('itemAvailableSwitch', { name: itemFormName || editingItem.name })}
            </Label>
            <Switch
              id="item-available"
              checked={itemFormAvailable}
              onCheckedChange={setItemFormAvailable}
            />
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-app-border">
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
          </div>
        </form>
      )}
    </AdminModal>
  );
}
