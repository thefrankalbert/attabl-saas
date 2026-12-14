'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogFooter } from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DatePickerField } from '@/components/ui/date-picker-field';
import AdminModal from '@/components/admin/AdminModal';
import type { Coupon } from '@/types/admin.types';
import { actionCreateCoupon, actionUpdateCoupon } from '@/app/actions/coupons';
import { isoToZonedDay } from '@/lib/timezones';
import { couponCodeSchema } from '@/lib/validations/coupon.schema';

interface CouponFormProps {
  tenantId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Fuseau IANA du restaurant (B35): les bornes se lisent dans CE fuseau. */
  timeZone: string;
  initialData?: Coupon | null;
}

export default function CouponForm({
  tenantId,
  isOpen,
  onClose,
  onSuccess,
  timeZone,
  initialData,
}: CouponFormProps) {
  const t = useTranslations('coupons');
  const tc = useTranslations('common');
  const [code, setCode] = useState(initialData?.code || '');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>(
    initialData?.discount_type || 'percentage',
  );
  const [discountValue, setDiscountValue] = useState<number | ''>(
    initialData?.discount_value ?? '',
  );
  const [minAmount, setMinAmount] = useState<number | ''>(initialData?.min_order_amount ?? '');
  const [maxDiscount, setMaxDiscount] = useState<number | ''>(
    initialData?.max_discount_amount ?? '',
  );
  // B35: les bornes sont enregistrees au debut et a la fin du jour du
  // RESTAURANT; elles se relisent dans son fuseau, jamais dans celui de
  // l'appareil (sinon ouvrir puis sauvegarder deplacait le coupon d'un jour).
  const [validFrom, setValidFrom] = useState(
    initialData?.valid_from ? isoToZonedDay(initialData.valid_from, timeZone) : '',
  );
  const [validUntil, setValidUntil] = useState(
    initialData?.valid_until ? isoToZonedDay(initialData.valid_until, timeZone) : '',
  );
  const [maxUses, setMaxUses] = useState<number | ''>(initialData?.max_uses ?? '');
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!code.trim()) {
      toast({ title: t('codeRequired'), variant: 'destructive' });
      return;
    }

    if (!couponCodeSchema.safeParse(code).success) {
      toast({ title: t('codeFormat'), variant: 'destructive' });
      return;
    }

    if (discountValue === '') {
      toast({ title: t('valueRequired'), variant: 'destructive' });
      return;
    }

    if (discountValue <= 0) {
      toast({ title: t('valueMustBePositive'), variant: 'destructive' });
      return;
    }

    if (discountType === 'percentage' && discountValue > 100) {
      toast({ title: t('percentageMax'), variant: 'destructive' });
      return;
    }

    setSubmitting(true);

    const payload = {
      code: code.toUpperCase().trim(),
      discount_type: discountType,
      discount_value: Number(discountValue),
      min_order_amount: minAmount ? Number(minAmount) : null,
      max_discount_amount: maxDiscount ? Number(maxDiscount) : null,
      valid_from: validFrom || null,
      valid_until: validUntil || null,
      max_uses: maxUses ? Number(maxUses) : null,
    };

    const result = initialData
      ? await actionUpdateCoupon(tenantId, initialData.id, payload)
      : await actionCreateCoupon(tenantId, payload);

    setSubmitting(false);

    if (result.error) {
      if (result.error.toLowerCase().includes('existe')) {
        toast({ title: t('codeExists'), variant: 'destructive' });
      } else {
        toast({
          title: t('createError'),
          description: result.error,
          variant: 'destructive',
        });
      }
      return;
    }

    toast({ title: initialData ? t('couponUpdated') : t('couponCreated') });
    onSuccess();
  };

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? t('editCoupon') : t('newCoupon')}
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        <FieldGroup>
          <Row label={t('codeField')} htmlFor="code">
            <Input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t('codePlaceholder')}
              maxLength={20}
              required
              className="font-mono uppercase tracking-wider"
            />
          </Row>
          <Row label={t('discountType')} labelId="coupon-discount-type-label">
            <ToggleGroup
              type="single"
              variant="outline"
              value={discountType}
              onValueChange={(value) => {
                if (value === 'percentage' || value === 'fixed') setDiscountType(value);
              }}
              aria-labelledby="coupon-discount-type-label"
              className="w-full"
            >
              <ToggleGroupItem
                value="percentage"
                className="data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
              >
                {t('typePercentageLabel')}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="fixed"
                className="data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
              >
                {t('typeFixedLabel')}
              </ToggleGroupItem>
            </ToggleGroup>
          </Row>
          <Row label={t('discountValue')} htmlFor="discountValue">
            <Input
              id="discountValue"
              type="number"
              min="0"
              max={discountType === 'percentage' ? 100 : undefined}
              step={discountType === 'percentage' ? '1' : '0.01'}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value ? Number(e.target.value) : '')}
              placeholder={discountType === 'percentage' ? 'Ex: 15' : 'Ex: 1000'}
              required
              className="w-32"
            />
          </Row>
          <Row label={t('minimumOrder')} htmlFor="minAmount">
            <Input
              id="minAmount"
              type="number"
              min="0"
              step="0.01"
              placeholder={t('optionalField')}
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value ? Number(e.target.value) : '')}
              className="w-32"
            />
          </Row>
          {discountType === 'percentage' && (
            <Row label={t('maximumDiscount')} htmlFor="maxDiscount">
              <Input
                id="maxDiscount"
                type="number"
                min="0"
                step="0.01"
                placeholder={t('optionalField')}
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value ? Number(e.target.value) : '')}
                className="w-32"
              />
            </Row>
          )}
          <Row label={t('maxUsages')} htmlFor="maxUses">
            <Input
              id="maxUses"
              type="number"
              min="0"
              step="1"
              placeholder={t('unlimitedIfEmpty')}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value ? Number(e.target.value) : '')}
              className="w-32"
            />
          </Row>
          <Row label={t('startDateField')} htmlFor="validFrom">
            <DatePickerField
              id="validFrom"
              value={validFrom}
              onChange={setValidFrom}
              placeholder={t('startDateField')}
            />
          </Row>
          <Row label={t('endDateField')} htmlFor="validUntil">
            <DatePickerField
              id="validUntil"
              value={validUntil}
              onChange={setValidUntil}
              placeholder={t('endDateField')}
            />
          </Row>
        </FieldGroup>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            {tc('cancel')}
          </Button>
          <Button type="submit" variant="default" disabled={submitting}>
            {submitting ? tc('saving') : initialData ? tc('save') : t('createCoupon')}
          </Button>
        </DialogFooter>
      </form>
    </AdminModal>
  );
}
