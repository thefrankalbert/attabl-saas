'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Delete02Icon,
  DragDropVerticalIcon,
  Loading03Icon,
  PlusSignIcon,
} from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldDescription, FieldGroup, FieldLegend, FieldSet } from '@/components/ui/field';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { Row } from '@/components/shared/FieldRow';
import type { ItemModifier } from '@/types/admin.types';
import { usePermissions } from '@/hooks/usePermissions';
import {
  actionCreateModifier,
  actionDeleteModifier,
  actionToggleModifierAvailable,
} from '@/app/actions/modifiers';

interface ItemModifierEditorProps {
  tenantId: string;
  menuItemId: string;
  menuItemName: string;
  modifiers: ItemModifier[];
  onUpdate: () => void;
  onClose: () => void;
}

export default function ItemModifierEditor({
  tenantId,
  menuItemId,
  menuItemName,
  modifiers: initialModifiers,
  onUpdate,
  onClose,
}: ItemModifierEditorProps) {
  const [modifiers, setModifiers] = useState<ItemModifier[]>(initialModifiers);
  const [newName, setNewName] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { toast } = useToast();
  const t = useTranslations('modifiers');
  const tc = useTranslations('common');
  // Meme regle que le serveur et que la base (`garder_prix_carte`): creer ou
  // supprimer un supplement PAYANT, c'est toucher a un prix (`menu.price`).
  const canPrice = usePermissions().can('menu.price');
  const isPriced = (mod: ItemModifier) => mod.price > 0 || mod.prices != null;
  /** Un refus de droit dit pourquoi ; une panne reste "erreur". */
  const refusalMessage = (code: 'forbidden' | undefined, priced: boolean): string =>
    code === 'forbidden' ? t(priced ? 'needsPriceRight' : 'needsEditRight') : tc('error');

  const handleAdd = async () => {
    const name = newName.trim();
    if (!name) return;

    const price = parseFloat(newPrice) || 0;
    if (price < 0) {
      toast({ title: t('priceNegative'), variant: 'destructive' });
      return;
    }
    // Sans le droit de prix, un supplement payant serait refuse par le serveur:
    // on le dit tout de suite, sans aller-retour.
    if (price > 0 && !canPrice) {
      toast({ title: t('needsPriceRight'), variant: 'destructive' });
      return;
    }
    setSaving(true);

    const result = await actionCreateModifier(tenantId, {
      tenant_id: tenantId,
      menu_item_id: menuItemId,
      name,
      name_en: newNameEn.trim() || null,
      price,
      is_available: true,
      display_order: modifiers.length,
    });

    setSaving(false);

    if (result.error) {
      toast({ title: refusalMessage(result.code, price > 0), variant: 'destructive' });
      return;
    }
    setModifiers((prev) => [...prev, result.data as ItemModifier]);
    setNewName('');
    setNewNameEn('');
    setNewPrice('');
    onUpdate();
    toast({ title: t('added') });
  };

  const handleDelete = async (mod: ItemModifier) => {
    setDeletingId(mod.id);
    const result = await actionDeleteModifier(tenantId, mod.id);
    setDeletingId(null);
    if (result.error) {
      toast({ title: refusalMessage(result.code, isPriced(mod)), variant: 'destructive' });
      return;
    }
    setModifiers((prev) => prev.filter((m) => m.id !== mod.id));
    onUpdate();
    toast({ title: t('deleted') });
  };

  const handleToggleAvailable = async (mod: ItemModifier) => {
    const result = await actionToggleModifierAvailable(tenantId, mod.id, !mod.is_available);
    if (result.error) {
      toast({ title: refusalMessage(result.code, false), variant: 'destructive' });
      return;
    }
    setModifiers((prev) =>
      prev.map((m) => (m.id === mod.id ? { ...m, is_available: !m.is_available } : m)),
    );
    onUpdate();
  };

  return (
    <div className="space-y-6">
      <FieldDescription>{t('editingFor', { item: menuItemName })}</FieldDescription>

      {/* Existing modifiers */}
      {modifiers.length > 0 ? (
        <ItemGroup className="gap-2">
          {modifiers.map((mod) => (
            <Item key={mod.id} role="listitem" variant="outline" size="sm" className="group">
              <ItemMedia>
                <HugeiconsIcon
                  size={16}
                  icon={DragDropVerticalIcon}
                  strokeWidth={1.5}
                  className="text-muted-foreground"
                />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>
                  <span>{mod.name}</span>
                  {mod.name_en && (
                    <span className="text-xs text-muted-foreground">({mod.name_en})</span>
                  )}
                </ItemTitle>
              </ItemContent>
              <ItemActions>
                <span className="text-sm font-medium tabular-nums">+{mod.price} FCFA</span>
                <Button
                  variant={mod.is_available ? 'outline' : 'secondary'}
                  size="sm"
                  onClick={() => handleToggleAvailable(mod)}
                >
                  {mod.is_available ? t('available') : t('unavailable')}
                </Button>
                {/* Supprimer un supplement payant exige `menu.price`: sans ce
                    droit le bouton n'est pas propose (il finirait en refus). */}
                {(canPrice || !isPriced(mod)) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(mod)}
                    disabled={deletingId === mod.id}
                    title={tc('delete')}
                    className="h-8 w-8 p-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                  >
                    {deletingId === mod.id ? (
                      <HugeiconsIcon
                        size={16}
                        icon={Loading03Icon}
                        strokeWidth={1.5}
                        className="animate-spin"
                      />
                    ) : (
                      <HugeiconsIcon size={16} icon={Delete02Icon} strokeWidth={1.5} />
                    )}
                  </Button>
                )}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      ) : (
        <FieldDescription>{t('empty')}</FieldDescription>
      )}

      {/* Add new modifier */}
      <FieldSet>
        <FieldLegend variant="label">{t('addNew')}</FieldLegend>
        <FieldGroup>
          <Row label={t('namePlaceholder')} htmlFor="modifier-name">
            <Input
              id="modifier-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </Row>
          <Row label={t('nameEnPlaceholder')} htmlFor="modifier-name-en">
            <Input
              id="modifier-name-en"
              value={newNameEn}
              onChange={(e) => setNewNameEn(e.target.value)}
            />
          </Row>
          <Row label={t('pricePlaceholder')} htmlFor="modifier-price">
            <Input
              id="modifier-price"
              type="number"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              className="w-32"
              min={0}
            />
          </Row>
        </FieldGroup>
        <Button onClick={handleAdd} disabled={saving || !newName.trim()} className="self-end">
          {saving ? (
            <HugeiconsIcon
              size={16}
              icon={Loading03Icon}
              strokeWidth={1.5}
              className="animate-spin"
            />
          ) : (
            <HugeiconsIcon size={16} icon={PlusSignIcon} strokeWidth={1.5} />
          )}
          {t('addNew')}
        </Button>
      </FieldSet>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {tc('close')}
        </Button>
      </DialogFooter>
    </div>
  );
}
