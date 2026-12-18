'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Delete02Icon } from '@hugeicons/core-free-icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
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
import { Checkbox } from '@/components/ui/checkbox';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
import { INGREDIENT_UNITS } from '@/types/inventory.types';
import { isFixedPurchaseFactor, purchaseFactor } from '@/lib/inventory/unit-conversion';
import type { IngredientUnit, INGREDIENT_UNITS as UNITS_TYPE } from '@/types/inventory.types';

export type ModalMode = 'add' | 'edit' | 'adjust' | 'loss' | null;

interface InventoryFormModalProps {
  isOpen: boolean;
  mode: ModalMode;
  onClose: () => void;
  formName: string;
  setFormName: Dispatch<SetStateAction<string>>;
  formUnit: IngredientUnit;
  setFormUnit: Dispatch<SetStateAction<IngredientUnit>>;
  formStock: string;
  setFormStock: Dispatch<SetStateAction<string>>;
  formMinAlert: string;
  setFormMinAlert: Dispatch<SetStateAction<string>>;
  formCostPerUnit: string;
  setFormCostPerUnit: Dispatch<SetStateAction<string>>;
  formCategory: string;
  setFormCategory: Dispatch<SetStateAction<string>>;
  formPurchaseUnit: string;
  setFormPurchaseUnit: Dispatch<SetStateAction<string>>;
  formUnitsPerPurchase: string;
  setFormUnitsPerPurchase: Dispatch<SetStateAction<string>>;
  confirmDeactivate: boolean;
  setConfirmDeactivate: Dispatch<SetStateAction<boolean>>;
  isSubmitting: boolean;
  handleSave: () => void;
  handleDeactivate: () => void;
  /**
   * Unit the ingredient is stored with today (edit mode only). Recipe lines and
   * current_stock are plain numbers in THAT unit - nothing is converted when it
   * changes - so the owner has to be warned before saving.
   */
  originalUnit?: IngredientUnit;
}

export default function InventoryFormModal({
  isOpen,
  mode,
  onClose,
  formName,
  setFormName,
  formUnit,
  setFormUnit,
  formStock,
  setFormStock,
  formMinAlert,
  setFormMinAlert,
  formCostPerUnit,
  setFormCostPerUnit,
  formCategory,
  setFormCategory,
  formPurchaseUnit,
  setFormPurchaseUnit,
  formUnitsPerPurchase,
  setFormUnitsPerPurchase,
  confirmDeactivate,
  setConfirmDeactivate,
  isSubmitting,
  handleSave,
  handleDeactivate,
  originalUnit,
}: InventoryFormModalProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const baseUnitShort = INGREDIENT_UNITS[formUnit]?.labelShort ?? formUnit;
  const hasPurchaseUnit = formPurchaseUnit.trim() !== '';
  // D5 (lot C stock): kg for a product in g, L for one in cl, or the base unit
  // itself: the factor is fixed (1 kg = 1000 g, 1 bouteille = 1), the "units
  // per purchase" field does not apply.
  const fixedFactor = hasPurchaseUnit && isFixedPurchaseFactor(formPurchaseUnit, formUnit);
  const parsedUpp = fixedFactor
    ? purchaseFactor({
        baseUnit: formUnit,
        purchaseUnit: formPurchaseUnit.trim(),
        unitsPerPurchase: 1,
      })
    : parseFloat(formUnitsPerPurchase);
  const showPurchaseHint = hasPurchaseUnit && parsedUpp > 0;
  const showFactorError = hasPurchaseUnit && !(parsedUpp > 0);
  // Recipe lines and current_stock are bare numbers in the ingredient's unit:
  // switching the unit reinterprets every one of them without converting any.
  const unitChanged = mode === 'edit' && !!originalUnit && originalUnit !== formUnit;
  // A notice the owner can scroll past is not enough here: the change silently
  // reinterprets the recorded stock AND every recipe line that uses the
  // ingredient, and nothing - not even verify_stock_ledger - would flag it
  // afterwards. So saving is blocked until it is acknowledged out loud.
  const [unitChangeAcknowledged, setUnitChangeAcknowledged] = useState(false);
  const blockedByUnitChange = unitChanged && !unitChangeAcknowledged;
  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'add' ? t('addIngredient') : t('editIngredient')}
      description={t('ingredientFormDesc')}
    >
      <FieldGroup>
        <Row label={tc('name')} htmlFor="ingredient-form-name">
          <Input
            id="ingredient-form-name"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            placeholder={t('ingredientNamePlaceholder')}
            autoFocus
          />
        </Row>

        <Field orientation="responsive">
          <FieldContent>
            <FieldLabel htmlFor="ingredient-form-unit">{tc('unit')}</FieldLabel>
            {unitChanged && originalUnit && (
              <>
                <FieldDescription role="alert" className="text-status-warning">
                  {t('unitChangeWarning', {
                    from: INGREDIENT_UNITS[originalUnit]?.labelShort ?? originalUnit,
                    to: baseUnitShort,
                  })}
                </FieldDescription>
                <Field orientation="horizontal">
                  <Checkbox
                    id="ingredient-form-unit-ack"
                    checked={unitChangeAcknowledged}
                    onCheckedChange={(checked) => setUnitChangeAcknowledged(checked === true)}
                  />
                  <FieldLabel htmlFor="ingredient-form-unit-ack" className="font-normal">
                    {t('unitChangeAcknowledge')}
                  </FieldLabel>
                </Field>
              </>
            )}
          </FieldContent>
          <div className="flex items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
            <Select value={formUnit} onValueChange={(val) => setFormUnit(val as IngredientUnit)}>
              <SelectTrigger id="ingredient-form-unit" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(INGREDIENT_UNITS) as IngredientUnit[]).map((u) => (
                  <SelectItem key={u} value={u}>
                    {(INGREDIENT_UNITS as typeof UNITS_TYPE)[u].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Field>

        {mode === 'add' && (
          <Row label={t('currentStock')} htmlFor="ingredient-form-stock">
            <Input
              id="ingredient-form-stock"
              type="number"
              step="0.01"
              className="w-32"
              value={formStock}
              onChange={(e) => setFormStock(e.target.value)}
              placeholder="0"
            />
          </Row>
        )}

        <Row label={t('minAlert')} htmlFor="ingredient-form-min-alert">
          <Input
            id="ingredient-form-min-alert"
            type="number"
            step="0.01"
            className="w-32"
            value={formMinAlert}
            onChange={(e) => setFormMinAlert(e.target.value)}
            placeholder="0"
          />
        </Row>

        <Row label={t('costPerUnit')} htmlFor="ingredient-form-cost">
          <Input
            id="ingredient-form-cost"
            type="number"
            step="0.0001"
            className="w-32"
            value={formCostPerUnit}
            onChange={(e) => setFormCostPerUnit(e.target.value)}
            placeholder="0"
          />
        </Row>

        <Row label={t('categoryOptional')} htmlFor="ingredient-form-category">
          <Input
            id="ingredient-form-category"
            value={formCategory}
            onChange={(e) => setFormCategory(e.target.value)}
            placeholder={t('categoryPlaceholder')}
          />
        </Row>

        <Row label={t('purchaseUnitOptional')} htmlFor="ingredient-form-purchase-unit">
          <Input
            id="ingredient-form-purchase-unit"
            value={formPurchaseUnit}
            onChange={(e) => setFormPurchaseUnit(e.target.value)}
            placeholder={t('purchaseUnit')}
            maxLength={40}
          />
        </Row>

        <Field orientation="responsive">
          <FieldContent>
            <FieldLabel htmlFor="ingredient-form-units-per-purchase">
              {t('unitsPerPurchase')}
            </FieldLabel>
            {showPurchaseHint && (
              <FieldDescription>
                {t('unitsPerPurchaseHint', {
                  purchaseUnit: formPurchaseUnit.trim(),
                  units: parsedUpp,
                  baseUnit: baseUnitShort,
                })}
              </FieldDescription>
            )}
            {showFactorError && <FieldError>{t('purchaseFactorInvalid')}</FieldError>}
          </FieldContent>
          <div className="flex items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
            <Input
              id="ingredient-form-units-per-purchase"
              type="number"
              step="0.001"
              min="0"
              className="w-32"
              value={fixedFactor ? String(parsedUpp) : formUnitsPerPurchase}
              disabled={fixedFactor}
              onChange={(e) => setFormUnitsPerPurchase(e.target.value)}
              placeholder="1"
            />
          </div>
        </Field>
      </FieldGroup>

      <DialogFooter className="mt-6 gap-2 sm:justify-between sm:gap-0">
        <div>
          {mode === 'edit' &&
            (confirmDeactivate ? (
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDeactivate} disabled={isSubmitting}>
                  {tc('confirm')}
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDeactivate(false)}>
                  {tc('cancel')}
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmDeactivate(true)}
                className="text-status-error hover:text-status-error gap-2"
              >
                <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.5} />
                {tc('delete')}
              </Button>
            ))}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSubmitting || blockedByUnitChange}
            variant="default"
          >
            {tc('save')}
          </Button>
        </div>
      </DialogFooter>
    </AdminModal>
  );
}
