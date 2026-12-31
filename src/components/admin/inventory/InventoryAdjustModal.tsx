'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminModal from '@/components/admin/AdminModal';
import { INGREDIENT_UNITS, MOVEMENT_TYPE_LABELS } from '@/types/inventory.types';
import type { Ingredient, MovementType } from '@/types/inventory.types';
import type { Supplier } from '@/types/supplier.types';
import { convertToBaseUnit } from '@/lib/inventory/unit-conversion';

interface InventoryAdjustModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIngredient: Ingredient | null;
  adjustType: MovementType;
  setAdjustType: Dispatch<SetStateAction<MovementType>>;
  adjustQty: string;
  setAdjustQty: Dispatch<SetStateAction<string>>;
  adjustNotes: string;
  setAdjustNotes: Dispatch<SetStateAction<string>>;
  adjustSupplierId: string;
  setAdjustSupplierId: Dispatch<SetStateAction<string>>;
  adjustUnitCost: string;
  setAdjustUnitCost: Dispatch<SetStateAction<string>>;
  receiveUnitMode: 'base' | 'purchase';
  setReceiveUnitMode: Dispatch<SetStateAction<'base' | 'purchase'>>;
  activeSuppliers: Supplier[];
  isSubmitting: boolean;
  handleAdjust: () => void;
}

export default function InventoryAdjustModal({
  isOpen,
  onClose,
  selectedIngredient,
  adjustType,
  setAdjustType,
  adjustQty,
  setAdjustQty,
  adjustNotes,
  setAdjustNotes,
  adjustSupplierId,
  setAdjustSupplierId,
  adjustUnitCost,
  setAdjustUnitCost,
  receiveUnitMode,
  setReceiveUnitMode,
  activeSuppliers,
  isSubmitting,
  handleAdjust,
}: InventoryAdjustModalProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');

  // Only manual_add on an ingredient with a purchase_unit offers the unit choice.
  const canReceiveInPurchaseUnit =
    adjustType === 'manual_add' && !!selectedIngredient?.purchase_unit;
  const baseUnitShort = selectedIngredient
    ? (INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort ?? selectedIngredient.unit)
    : '';

  // Live preview of the converted base-unit quantity when receiving in the
  // purchase unit. convertToBaseUnit throws on qty < 0 or unitsPerPurchase <= 0
  // (unreachable given the NOT NULL DEFAULT 1 + CHECK > 0, but guard the render
  // path anyway - never throw during render). Show nothing until inputs are valid.
  let convertedHint: string | null = null;
  if (
    canReceiveInPurchaseUnit &&
    receiveUnitMode === 'purchase' &&
    selectedIngredient &&
    adjustQty.trim() !== ''
  ) {
    const qty = parseFloat(adjustQty);
    const unitsPerPurchase = Number(selectedIngredient.units_per_purchase);
    if (Number.isFinite(qty) && qty >= 0 && unitsPerPurchase > 0) {
      const converted = convertToBaseUnit({
        quantity: qty,
        baseUnit: selectedIngredient.unit,
        purchaseUnit: selectedIngredient.purchase_unit,
        unitsPerPurchase,
      });
      convertedHint = t('convertedTo', { qty: converted, unit: baseUnitShort });
    }
  }
  // The purchase price is typed in the SAME unit as the quantity.
  const enteredUnit =
    canReceiveInPurchaseUnit && receiveUnitMode === 'purchase'
      ? (selectedIngredient?.purchase_unit ?? baseUnitShort)
      : baseUnitShort;
  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={canReceiveInPurchaseUnit ? t('receiveStock') : t('adjustStock')}
      size="sm"
    >
      {selectedIngredient && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-app-text">{selectedIngredient.name}</span>
            <Badge variant="outline" className="font-normal tabular-nums">
              {t('currentStock')} : {selectedIngredient.current_stock}{' '}
              {INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort}
            </Badge>
          </div>

          <div className="space-y-4">
            <div>
              <Label
                htmlFor="adjust-movement-type"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('movementType')}
              </Label>
              <Select
                value={adjustType}
                onValueChange={(val) => setAdjustType(val as MovementType)}
              >
                <SelectTrigger id="adjust-movement-type" className="h-10 w-full sm:w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* "Ajustement" n'est plus propose: le service le traite comme un
                      retrait (signe negatif), donc "ajuster de 1" un stock de 5
                      donnait 4. Meme effet que "Retrait manuel" sous un nom qui
                      laissait croire a une correction vers la valeur saisie
                      (audit 2026-11-10, C-044). Pour corriger un stock vers une
                      valeur comptee, c'est l'inventaire physique. */}
                  {(['manual_add', 'manual_remove', 'opening'] as MovementType[]).map((mt) => (
                    <SelectItem key={mt} value={mt}>
                      {MOVEMENT_TYPE_LABELS[mt].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {canReceiveInPurchaseUnit && selectedIngredient && (
              <div>
                <Label
                  htmlFor="adjust-enter-in"
                  className="text-xs font-medium text-app-text-secondary mb-1 block"
                >
                  {t('enterIn')}
                </Label>
                <Select
                  value={receiveUnitMode}
                  onValueChange={(val) => setReceiveUnitMode(val as 'base' | 'purchase')}
                >
                  <SelectTrigger id="adjust-enter-in" className="h-10 w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="base">
                      {t('enterInBaseUnit', { unit: baseUnitShort })}
                    </SelectItem>
                    <SelectItem value="purchase">
                      {t('enterInPurchaseUnit', { unit: selectedIngredient.purchase_unit ?? '' })}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <Label
                htmlFor="adjust-quantity"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {tc('quantity')}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="adjust-quantity"
                  type="number"
                  step="0.01"
                  className="w-28"
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  placeholder="0"
                  autoFocus
                />
                <span className="text-sm text-app-text-secondary">{enteredUnit}</span>
              </div>
              {convertedHint && <p className="text-xs text-app-text-muted mt-1">{convertedHint}</p>}
              {adjustType === 'opening' && (
                <p className="text-xs text-app-text-muted mt-1">{t('openingStockHint')}</p>
              )}
              {adjustType === 'manual_remove' && (
                <p className="text-xs text-app-text-muted mt-1">{t('removeCostHint')}</p>
              )}
              {adjustType === 'manual_remove' &&
                parseFloat(adjustQty) > selectedIngredient.current_stock && (
                  <p role="alert" className="text-xs text-status-warning mt-1">
                    {t('exceedsStockWarning', {
                      stock: selectedIngredient.current_stock,
                      unit: baseUnitShort,
                    })}
                  </p>
                )}
            </div>

            {adjustType === 'manual_add' && (
              <div>
                <Label
                  htmlFor="adjust-unit-cost"
                  className="text-xs font-medium text-app-text-secondary mb-1 block"
                >
                  {t('purchasePriceLabel', { unit: enteredUnit })}
                </Label>
                <Input
                  id="adjust-unit-cost"
                  className="w-32"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.0001"
                  value={adjustUnitCost}
                  onChange={(e) => setAdjustUnitCost(e.target.value)}
                  placeholder={t('purchasePricePlaceholder')}
                  aria-describedby="adjust-unit-cost-hint"
                />
                <p id="adjust-unit-cost-hint" className="text-xs text-app-text-muted mt-1">
                  {t('purchasePriceHint')}
                </p>
              </div>
            )}

            {adjustType === 'manual_add' && activeSuppliers.length > 0 && (
              <div>
                <Label
                  htmlFor="adjust-supplier"
                  className="text-xs font-medium text-app-text-secondary mb-1 block"
                >
                  {t('supplierOptional')}
                </Label>
                <Select
                  value={adjustSupplierId || '__none__'}
                  onValueChange={(val) => setAdjustSupplierId(val === '__none__' ? '' : val)}
                >
                  <SelectTrigger id="adjust-supplier" className="h-10 w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__"> - {tc('none')} - </SelectItem>
                    {activeSuppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <Label
                htmlFor="adjust-notes"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('notesOptional')}
              </Label>
              <Input
                id="adjust-notes"
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder={t('adjustReasonPlaceholder')}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-6">
            <Button variant="ghost" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleAdjust} disabled={!adjustQty || isSubmitting} variant="default">
              {tc('confirm')}
            </Button>
          </div>
        </>
      )}
    </AdminModal>
  );
}
