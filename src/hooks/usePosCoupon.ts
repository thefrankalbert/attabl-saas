'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';

export interface AppliedCoupon {
  id: string;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  discountAmount: number;
  /** Cart total the discount was computed on; a different cart re-checks it. */
  validatedTotal: number;
  /**
   * Lot 3 : autorisation d'un responsable (poste dont "Remise" est borne),
   * demandee quand le coupon est applique, valable 2 minutes pour CE coupon.
   */
  overrideId?: string;
}

/**
 * Coupon entry, validation and re-check of the till for a cart total (split out
 * of usePOSData). `requireOverride` (lot 3) : pour un poste borne, demande le
 * code d'un responsable pour ce coupon ; `null` = renonce, le coupon n'est pas
 * applique.
 */
export function usePosCoupon(
  total: number,
  requireOverride?: (couponId: string) => Promise<string | null>,
) {
  const t = useTranslations('pos');
  // --- Coupon state ---------------------------------------
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const appliedRef = useRef<AppliedCoupon | null>(null);
  useEffect(() => {
    appliedRef.current = appliedCoupon;
  }, [appliedCoupon]);
  // --- Coupon validation (client-side preview) ------------
  const validateCoupon = useCallback(
    async (code: string) => {
      if (!code.trim()) return;
      setCouponLoading(true);
      setCouponError('');
      // BUG-38: Abort coupon validation after 10s to prevent hanging requests
      try {
        const res = await fetch('/api/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, subtotal: total }),
          signal: AbortSignal.timeout(10000),
        });
        // 5xx = panne, pas un verdict sur le code.
        if (res.status >= 500) throw new Error(`Coupon validation ${res.status}`);
        const data: {
          valid: boolean;
          coupon?: {
            id: string;
            code: string;
            discount_type: 'percentage' | 'fixed';
            discount_value: number;
          };
          discountAmount: number;
          error?: string;
        } = await res.json();
        if (data.valid && data.coupon) {
          // Re-controle d'un coupon deja valide pour ce panier : l'autorisation
          // deja obtenue suit le coupon (meme identifiant).
          const previous = appliedRef.current;
          let overrideId =
            previous && previous.id === data.coupon.id ? previous.overrideId : undefined;
          if (requireOverride && !overrideId) {
            const granted = await requireOverride(data.coupon.id);
            if (!granted) {
              setAppliedCoupon(null);
              return;
            }
            overrideId = granted;
          }
          setAppliedCoupon({
            overrideId,
            id: data.coupon.id,
            code: data.coupon.code,
            discount_type: data.coupon.discount_type,
            discount_value: data.coupon.discount_value,
            discountAmount: data.discountAmount,
            validatedTotal: total,
          });
          setCouponCode('');
        } else {
          // Also drops a coupon that no longer applies to the changed cart.
          setAppliedCoupon(null);
          setCouponError(data.error || t('couponInvalid'));
        }
      } catch (err) {
        logger.error('Coupon validation failed', err);
        // Not checked = not applied: keeping a discount computed on another
        // cart would announce a wrong amount.
        setAppliedCoupon(null);
        setCouponError(t('couponValidationError'));
      } finally {
        setCouponLoading(false);
      }
    },
    [total, t, requireOverride],
  );

  const removeCoupon = useCallback(() => {
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError('');
  }, []);

  // The discount was computed on the cart as it was: a percentage, a minimum
  // order or a cap all depend on the total. Re-check it (server is the source of
  // truth) once the cart settles, instead of announcing a stale discount.
  const appliedCode = appliedCoupon?.code;
  const couponTotal = appliedCoupon?.validatedTotal;
  useEffect(() => {
    if (!appliedCode || couponTotal === total) return;
    const timer = setTimeout(() => {
      void validateCoupon(appliedCode);
    }, 400);
    return () => clearTimeout(timer);
  }, [appliedCode, couponTotal, total, validateCoupon]);

  return {
    couponCode,
    setCouponCode,
    appliedCoupon,
    setAppliedCoupon,
    couponLoading,
    couponError,
    setCouponError,
    validateCoupon,
    removeCoupon,
  };
}
