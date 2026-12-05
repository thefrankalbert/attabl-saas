'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DatePickerField } from '@/components/ui/date-picker-field';
import AdminModal from '@/components/admin/AdminModal';
import type { Coupon, CurrencyCode } from '@/types/admin.types';
import { actionCreateCoupon, actionUpdateCoupon } from '@/app/actions/coupons';
import { isoToZonedDay } from '@/lib/timezones';
import { couponCodeSchema } from '@/lib/validations/coupon.schema';

interface CouponFormProps {
  tenantId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currency: CurrencyCode;
  /** Fuseau IANA du restaurant (B35): les bornes se lisent dans CE fuseau. */
  timeZone: string;
  initialData?: Coupon | null;
}

export default function CouponForm({
  tenantId,
  isOpen,
  onClose,
  onSuccess,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currency,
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
      <form onSubmit={handleSubmit} className="pt-5 space-y-5">
        {/* Code */}
        <div className="space-y-2">
          <Label htmlFor="code">{t('codeField')}</Label>
          <Input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={t('codePlaceholder')}
            maxLength={20}
            required
            className="w-48 font-mono uppercase tracking-wider"
          />
        </div>

        {/* Discount Type + Value */}
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-2">
            <Label id="coupon-discount-type-label">{t('discountType')}</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={discountType}
              onValueChange={(value) => {
                if (value === 'percentage' || value === 'fixed') setDiscountType(value);
              }}
              aria-labelledby="coupon-discount-type-label"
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
          </div>
          <div className="space-y-2">
            <Label htmlFor="discountValue">{t('discountValue')}</Label>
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
          </div>
        </div>

        {/* Min Order Amount + Max Discount (percentage only) */}
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-2">
            <Label htmlFor="minAmount">{t('minimumOrder')}</Label>
            <Input
              id="minAmount"
              type="number"
              min="0"
              step="0.01"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value ? Number(e.target.value) : '')}
              placeholder={t('optionalField')}
              className="w-32"
            />
          </div>
          {discountType === 'percentage' && (
            <div className="space-y-2">
              <Label htmlFor="maxDiscount">{t('maximumDiscount')}</Label>
              <Input
                id="maxDiscount"
                type="number"
                min="0"
                step="0.01"
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(e.target.value ? Number(e.target.value) : '')}
                placeholder={t('optionalField')}
                className="w-32"
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="maxUses">{t('maxUsages')}</Label>
            <Input
              id="maxUses"
              type="number"
              min="0"
              step="1"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value ? Number(e.target.value) : '')}
              placeholder={t('unlimitedIfEmpty')}
              className="w-32"
            />
          </div>
        </div>

        {/* Date Range */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="validFrom">{t('startDateField')}</Label>
            <DatePickerField
              id="validFrom"
              value={validFrom}
              onChange={setValidFrom}
              placeholder={t('startDateField')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="validUntil">{t('endDateField')}</Label>
            <DatePickerField
              id="validUntil"
              value={validUntil}
              onChange={setValidUntil}
              placeholder={t('endDateField')}
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-app-border">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            {tc('cancel')}
          </Button>
          <Button type="submit" variant="default" disabled={submitting}>
            {submitting ? tc('saving') : initialData ? tc('save') : t('createCoupon')}
          </Button>
        </div>
      </form>
    </AdminModal>
  );
}
