'use client';

import { formatQuantity } from '@/lib/inventory/quantity-format';
import type { Dispatch, SetStateAction } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AdminModal from '@/components/admin/AdminModal';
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
    <AdminModal isOpen={isOpen} onClose={onClose} title={t('declareLoss')} size="sm">
      {selectedIngredient && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-app-text">{selectedIngredient.name}</span>
            <Badge variant="outline" className="font-normal tabular-nums">
              {t('currentStock')} : {formatQuantity(selectedIngredient.current_stock, locale)}{' '}
              {INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort}
            </Badge>
          </div>

          <div className="space-y-4">
            <div>
              <Label
                htmlFor="loss-reason"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('lossReason')}
              </Label>
              <Select
                value={lossReason}
                onValueChange={(val) => setLossReason(val as LossReasonCode)}
              >
                <SelectTrigger id="loss-reason" className="h-10 w-full sm:w-64">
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
            </div>

            <div>
              <Label
                htmlFor="loss-quantity"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('lossQty')}
              </Label>
              <div className="flex items-center gap-2">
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
              {parseFloat(lossQty) > selectedIngredient.current_stock && (
                <p role="alert" className="text-xs text-status-warning mt-1">
                  {t('exceedsStockWarning', {
                    stock: selectedIngredient.current_stock,
                    unit: INGREDIENT_UNITS[selectedIngredient.unit]?.labelShort ?? '',
                  })}
                </p>
              )}
            </div>

            <div>
              <Label
                htmlFor="loss-notes"
                className="text-xs font-medium text-app-text-secondary mb-1 block"
              >
                {t('lossNotes')}
              </Label>
              <Textarea
                id="loss-notes"
                value={lossNotes}
                onChange={(e) => setLossNotes(e.target.value)}
                placeholder={t('notesOptional')}
                rows={3}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-6">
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
          </div>
        </>
      )}
    </AdminModal>
  );
}
