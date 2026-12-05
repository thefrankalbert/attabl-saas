'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowRight02Icon,
  Cancel01Icon,
  Loading03Icon,
  SentIcon,
  StickyNote01Icon,
  Tag01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useSegmentTerms } from '@/hooks/useSegmentTerms';

import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/utils/currency';
import type { CurrencyCode, PricingBreakdown } from '@/types/admin.types';
import type { CartItem, AppliedCoupon } from '@/hooks/usePOSData';
import { isEnterToSubmit } from '@/lib/utils/enter-key';

interface POSCartFooterProps {
  cart: CartItem[];
  currency: CurrencyCode;
  pricing: PricingBreakdown;
  totalItems: number;

  // Order-level notes
  orderNotes: string;
  setOrderNotes: (notes: string) => void;
  showOrderNotes: boolean;
  setShowOrderNotes: React.Dispatch<React.SetStateAction<boolean>>;

  // Coupon
  enableCoupons: boolean;
  couponCode: string;
  setCouponCode: (code: string) => void;
  appliedCoupon: AppliedCoupon | null;
  couponLoading: boolean;
  couponError: string;
  onValidateCoupon: (code: string) => void;
  onRemoveCoupon: () => void;

  // Payment
  onPrintOrder: () => void;
  busy?: boolean;
  /** Absent quand le membre n'encaisse pas (`orders.pay`): seul "Envoyer" reste. */
  onCheckout?: () => void;
}

export function POSCartFooter({
  cart,
  currency,
  pricing,
  totalItems,
  orderNotes,
  setOrderNotes,
  showOrderNotes,
  setShowOrderNotes,
  enableCoupons,
  couponCode,
  setCouponCode,
  appliedCoupon,
  couponLoading,
  couponError,
  onValidateCoupon,
  onRemoveCoupon,
  onPrintOrder,
  busy = false,
  onCheckout,
}: POSCartFooterProps) {
  const t = useTranslations('pos');
  const tc = useTranslations('common');
  const seg = useSegmentTerms();

  return (
    <div className="border-t border-app-border px-4 py-3 space-y-2">
      {/* Order note + Coupon on same line */}
      <div className="flex items-center gap-2">
        {/* Order note toggle */}
        <Button
          type="button"
          variant="ghost"
          aria-expanded={showOrderNotes}
          onClick={() => setShowOrderNotes((prev) => !prev)}
          className={cn(
            'flex items-center gap-1 text-xs font-medium shrink-0 min-h-[44px] px-2',
            orderNotes
              ? 'text-[var(--warning)]'
              : 'text-app-text-muted hover:text-app-text-secondary',
          )}
        >
          <HugeiconsIcon size={12} icon={StickyNote01Icon} strokeWidth={1.5} />
          <span>{t('orderNote')}</span>
          {orderNotes && <span className="w-1.5 h-1.5 rounded-full bg-[var(--warning)] shrink-0" />}
        </Button>

        {/* Coupon inline (only if enabled in tenant settings) */}
        {enableCoupons && (
          <div className="flex-1 min-w-0">
            {appliedCoupon ? (
              <div className="flex items-center gap-1 animate-in fade-in">
                <div className="flex items-center gap-1 text-[var(--success)] border border-[var(--border)] rounded-md px-2 py-1 text-[10px] font-medium min-w-0">
                  <HugeiconsIcon
                    size={10}
                    icon={Tag01Icon}
                    strokeWidth={1.5}
                    className="shrink-0"
                  />
                  <span className="truncate">{appliedCoupon.code}</span>
                  <span className="text-[var(--success)] shrink-0">
                    -
                    {appliedCoupon.discount_type === 'percentage'
                      ? `${appliedCoupon.discount_value}%`
                      : formatCurrency(appliedCoupon.discountAmount, currency)}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('removeCoupon')}
                  onClick={onRemoveCoupon}
                  className="min-h-[44px] min-w-[44px] text-app-text-muted hover:text-status-error shrink-0"
                >
                  <HugeiconsIcon size={12} icon={Cancel01Icon} strokeWidth={1.5} />
                </Button>
              </div>
            ) : (
              <div className="flex gap-1">
                <Input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder={t('couponPlaceholder')}
                  aria-label={t('couponPlaceholder')}
                  className="min-h-[44px] text-base md:text-xs flex-1 min-w-0"
                  onKeyDown={(e) => {
                    if (isEnterToSubmit(e) && couponCode.trim()) onValidateCoupon(couponCode);
                  }}
                  disabled={couponLoading || cart.length === 0}
                />
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('applyCoupon')}
                  className="min-h-[44px] min-w-[44px] px-2 text-xs shrink-0"
                  disabled={!couponCode.trim() || couponLoading || cart.length === 0}
                  onClick={() => onValidateCoupon(couponCode)}
                >
                  {couponLoading ? (
                    <HugeiconsIcon
                      size={12}
                      icon={Loading03Icon}
                      strokeWidth={1.5}
                      className="animate-spin"
                    />
                  ) : (
                    <HugeiconsIcon size={12} icon={Tag01Icon} strokeWidth={1.5} />
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable notes textarea */}
      {showOrderNotes && (
        <Textarea
          value={orderNotes}
          onChange={(e) => setOrderNotes(e.target.value)}
          maxLength={500}
          placeholder={t('orderNotePlaceholder')}
          aria-label={t('orderNote')}
          rows={2}
          className="w-full p-2 text-base md:text-xs border border-app-border rounded-lg bg-app-elevated text-app-text placeholder:text-app-text-muted outline-none focus:border-accent/40 resize-none animate-in fade-in slide-in-from-top-1"
        />
      )}

      {/* Coupon error */}
      {enableCoupons && couponError && (
        <p className="text-xs text-status-error font-medium animate-in fade-in">{couponError}</p>
      )}

      {/* Pricing breakdown */}
      {(pricing.taxAmount > 0 || pricing.serviceChargeAmount > 0 || pricing.discountAmount > 0) && (
        <div className="space-y-1">
          <div className="flex justify-between items-baseline">
            <span className="text-[11px] text-app-text-muted">
              {tc('subtotal')} ({t('itemsCount', { count: totalItems })})
            </span>
            <span className="text-xs font-medium text-app-text-secondary tabular-nums font-mono">
              {formatCurrency(pricing.subtotal, currency)}
            </span>
          </div>
          {pricing.discountAmount > 0 && (
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] text-[var(--success)]">{tc('discount')}</span>
              <span className="text-xs font-medium text-[var(--success)] tabular-nums font-mono">
                -{formatCurrency(pricing.discountAmount, currency)}
              </span>
            </div>
          )}
          {pricing.taxAmount > 0 && (
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] text-app-text-muted">{tc('tax')}</span>
              <span className="text-xs font-medium text-app-text-secondary tabular-nums font-mono">
                {formatCurrency(pricing.taxAmount, currency)}
              </span>
            </div>
          )}
          {pricing.serviceChargeAmount > 0 && (
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] text-app-text-muted">{tc('service')}</span>
              <span className="text-xs font-medium text-app-text-secondary tabular-nums font-mono">
                {formatCurrency(pricing.serviceChargeAmount, currency)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Total */}
      <div className="flex justify-between items-baseline">
        <div className="flex items-baseline gap-2">
          <span className="text-xs text-app-text-muted font-medium uppercase tracking-wide">
            {tc('total')}
          </span>
          {totalItems > 0 &&
            pricing.taxAmount <= 0 &&
            pricing.serviceChargeAmount <= 0 &&
            pricing.discountAmount <= 0 && (
              <span className="text-[10px] text-app-text-muted">
                ({t('itemsCount', { count: totalItems })})
              </span>
            )}
        </div>
        <span className="text-2xl font-bold text-app-text tabular-nums tracking-tight">
          {formatCurrency(pricing.total, currency)}
        </span>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-7 gap-2">
        <Button
          data-testid="pos-send-order"
          variant="outline"
          className={cn(
            'min-h-[48px] rounded-xl gap-1.5 touch-manipulation',
            onCheckout ? 'col-span-2' : 'col-span-7',
          )}
          disabled={cart.length === 0 || busy}
          onClick={onPrintOrder}
          aria-label={t('sendToKitchen', { place: seg.production.toLowerCase() })}
          title={t('sendToKitchen', { place: seg.production.toLowerCase() })}
        >
          <HugeiconsIcon size={16} icon={SentIcon} strokeWidth={1.5} />
          <span className="hidden @sm:inline text-xs">{t('printShort')}</span>
        </Button>
        {onCheckout && (
          <Button
            variant="default"
            className="col-span-5 min-h-[48px] rounded-xl px-2 @sm:px-4 text-xs @sm:text-sm font-bold touch-manipulation"
            disabled={cart.length === 0 || busy}
            onClick={onCheckout}
          >
            <HugeiconsIcon
              size={16}
              icon={Tick02Icon}
              strokeWidth={1.5}
              className="shrink-0 hidden @sm:inline"
            />
            <span className="truncate">{t('validatePayment')}</span>
            <HugeiconsIcon
              size={16}
              icon={ArrowRight02Icon}
              strokeWidth={1.5}
              className="ml-1 shrink-0 opacity-80 hidden @sm:inline"
            />
          </Button>
        )}
      </div>
    </div>
  );
}
