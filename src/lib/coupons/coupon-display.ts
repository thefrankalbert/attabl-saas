/** Champs lus (la base peut renvoyer null pour une colonne vide). */
interface CouponUsage {
  current_uses?: number | null;
  max_uses?: number | null;
}
interface CouponLife extends CouponUsage {
  is_active: boolean;
  valid_from?: string | null;
  valid_until?: string | null;
}

export type CouponDisplayStatus = 'inactive' | 'scheduled' | 'expired' | 'exhausted' | 'active';

/** Pourcentage d'utilisation (0 a 100) ou null quand le coupon n'a pas de limite. */
export function couponUsagePercent(coupon: CouponUsage): number | null {
  const max = coupon.max_uses;
  if (!max || max <= 0) return null;
  const pct = Math.round(((coupon.current_uses ?? 0) / max) * 100);
  return Math.min(100, Math.max(0, pct));
}

/** Statut affiche: la desactivation manuelle prime, puis planifie, expire, epuise, sinon actif. */
export function couponDisplayStatus(
  coupon: CouponLife,
  now: Date = new Date(),
): CouponDisplayStatus {
  if (!coupon.is_active) return 'inactive';
  if (coupon.valid_from && new Date(coupon.valid_from) > now) return 'scheduled';
  if (coupon.valid_until && new Date(coupon.valid_until) < now) return 'expired';
  if (couponUsagePercent(coupon) === 100) return 'exhausted';
  return 'active';
}
