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

/** Quota atteint, sur les valeurs brutes (meme regle que le serveur: current_uses >= max_uses). */
function isExhausted(coupon: CouponUsage): boolean {
  const max = coupon.max_uses;
  return !!max && max > 0 && (coupon.current_uses ?? 0) >= max;
}

/** Pourcentage d'utilisation (0 a 100) ou null sans limite. 100 seulement quand le quota est atteint. */
export function couponUsagePercent(coupon: CouponUsage): number | null {
  const max = coupon.max_uses;
  if (!max || max <= 0) return null;
  if (isExhausted(coupon)) return 100;
  const pct = Math.round(((coupon.current_uses ?? 0) / max) * 100);
  return Math.min(99, Math.max(0, pct));
}

/** Statut affiche: la desactivation manuelle prime, puis planifie, expire, epuise, sinon actif. */
export function couponDisplayStatus(
  coupon: CouponLife,
  now: Date = new Date(),
): CouponDisplayStatus {
  if (!coupon.is_active) return 'inactive';
  if (coupon.valid_from && new Date(coupon.valid_from) > now) return 'scheduled';
  if (coupon.valid_until && new Date(coupon.valid_until) < now) return 'expired';
  if (isExhausted(coupon)) return 'exhausted';
  return 'active';
}
