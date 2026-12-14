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
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminModal from '@/components/admin/AdminModal';
import { Row } from '@/components/shared/FieldRow';
import { INGREDIENT_UNITS, LOSS_REASONS } from '@/types/inventory.types';
import type { Ingredient, LossReasonCode } from '@/types/inventory.types';

interface InventoryLossModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIngredient: Ingredient | null;
  lossReason: LossReasonCode;
  setLossReason: Dispatch<SetStateAction<LossReasonCode>>;
  lossQty: string;
  setLossQty: Dispatch<SetStateAction<string>>;
  lossNotes: string;
  setLossNotes: Dispatch<SetStateAction<string>>;
  isSubmitting: boolean;
  handleRecordLoss: () => void;
}

export default function InventoryLossModal({
  isOpen,
  onClose,
  selectedIngredient,
  lossReason,
  setLossReason,
  lossQty,
  setLossQty,
  lossNotes,
  setLossNotes,
  isSubmitting,
  handleRecordLoss,
}: InventoryLossModalProps) {
  const t = useTranslations('inventory');
  const tl = useTranslations('losses');
  const tc = useTranslations('common');
  const locale = useLocale();
  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={t('declareLoss')}
      description={
        selectedIngredient
          ? `${selectedIngredient.name} - ${t('currentStock')} : ${formatQuantity(selectedIngredient.current_stock, locale)} ${INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort}`
          : undefined
      }
    >
      {selectedIngredient && (
        <>
          <FieldGroup>
            <Row label={t('lossReason')} htmlFor="loss-reason">
              <Select
                value={lossReason}
                onValueChange={(val) => setLossReason(val as LossReasonCode)}
              >
                <SelectTrigger id="loss-reason" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LOSS_REASONS.map((reason) => (
                    <SelectItem key={reason} value={reason}>
                      {tl(`reason_${reason}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>

            <Field orientation="responsive">
              <FieldContent>
                <FieldLabel htmlFor="loss-quantity">{t('lossQty')}</FieldLabel>
                {parseFloat(lossQty) > selectedIngredient.current_stock && (
                  <FieldDescription role="alert" className="text-status-warning">
                    {t('exceedsStockWarning', {
                      stock: selectedIngredient.current_stock,
                      unit: INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort ?? '',
                    })}
                  </FieldDescription>
                )}
              </FieldContent>
              <div className="flex items-center gap-2 @md/field-group:w-64! @md/field-group:shrink-0">
                <Input
                  id="loss-quantity"
                  type="number"
                  step="0.01"
                  className="w-28"
                  value={lossQty}
                  onChange={(e) => setLossQty(e.target.value)}
                  placeholder="0"
                  autoFocus
                />
                <span className="text-sm text-app-text-secondary">
                  {INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort}
                </span>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="loss-notes">{t('lossNotes')}</FieldLabel>
              <Textarea
                id="loss-notes"
                value={lossNotes}
                onChange={(e) => setLossNotes(e.target.value)}
                placeholder={t('notesOptional')}
                rows={3}
              />
            </Field>
          </FieldGroup>

          <DialogFooter className="mt-6 gap-2 sm:gap-0">
            <Button variant="ghost" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button
              onClick={handleRecordLoss}
              disabled={!lossQty || isSubmitting}
              variant="default"
            >
              {tc('confirm')}
            </Button>
          </DialogFooter>
        </>
      )}
    </AdminModal>
  );
}
