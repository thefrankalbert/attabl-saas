'use client';

import { formatQuantity } from '@/lib/inventory/quantity-format';
import type { Dispatch, SetStateAction } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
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
  const locale = useLocale();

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
      description={
        selectedIngredient
          ? `${selectedIngredient.name} - ${t('currentStock')} : ${formatQuantity(selectedIngredient.current_stock, locale)} ${baseUnitShort}`
          : undefined
      }
    >
      {selectedIngredient && (
        <>
          <FieldGroup>
            <Row label={t('movementType')} htmlFor="adjust-movement-type">
              <Select
                value={adjustType}
                onValueChange={(val) => setAdjustType(val as MovementType)}
              >
                <SelectTrigger id="adjust-movement-type" className="h-10">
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
            </Row>

            {canReceiveInPurchaseUnit && selectedIngredient && (
              <Row label={t('enterIn')} htmlFor="adjust-enter-in">
                <Select
                  value={receiveUnitMode}
                  onValueChange={(val) => setReceiveUnitMode(val as 'base' | 'purchase')}
                >
                  <SelectTrigger id="adjust-enter-in" className="h-10">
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
              </Row>
            )}

            <Field orientation="responsive">
              <FieldContent>
                <FieldLabel htmlFor="adjust-quantity">{tc('quantity')}</FieldLabel>
                {convertedHint && <FieldDescription>{convertedHint}</FieldDescription>}
                {adjustType === 'opening' && (
                  <FieldDescription>{t('openingStockHint')}</FieldDescription>
                )}
                {adjustType === 'manual_remove' &&
                  parseFloat(adjustQty) > selectedIngredient.current_stock && (
                    <FieldDescription role="alert" className="text-status-warning">
                      {t('exceedsStockWarning', {
                        stock: selectedIngredient.current_stock,
                        unit: baseUnitShort,
                      })}
                    </FieldDescription>
                  )}
              </FieldContent>
              <div className="flex items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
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
            </Field>

            {adjustType === 'manual_add' && (
              <Field orientation="responsive">
                <FieldContent>
                  <FieldLabel htmlFor="adjust-unit-cost">
                    {t('purchasePriceLabel', { unit: enteredUnit })}
                  </FieldLabel>
                  <FieldDescription id="adjust-unit-cost-hint">
                    {t('purchasePriceHint')}
                  </FieldDescription>
                </FieldContent>
                <div className="flex items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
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
                </div>
              </Field>
            )}

            {adjustType === 'manual_add' && activeSuppliers.length > 0 && (
              <Row label={t('supplierOptional')} htmlFor="adjust-supplier">
                <Select
                  value={adjustSupplierId || '__none__'}
                  onValueChange={(val) => setAdjustSupplierId(val === '__none__' ? '' : val)}
                >
                  <SelectTrigger id="adjust-supplier" className="h-10">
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
              </Row>
            )}

            <Row label={t('notesOptional')} htmlFor="adjust-notes">
              <Input
                id="adjust-notes"
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder={t('adjustReasonPlaceholder')}
              />
            </Row>
          </FieldGroup>

          <DialogFooter className="mt-6 gap-2 sm:gap-0">
            <Button variant="ghost" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleAdjust} disabled={!adjustQty || isSubmitting} variant="default">
              {tc('confirm')}
            </Button>
          </DialogFooter>
        </>
      )}
    </AdminModal>
  );
}
