import type { SupabaseClient } from '@supabase/supabase-js';
import type { Coupon } from '@/types/admin.types';
import type { Database } from '@/types/database.generated';
import type { CurrencyCode } from '@/lib/constants';
import { roundForCurrency } from '@/lib/utils/money';
import { ServiceError } from './errors';
import { logger } from '@/lib/logger';
import { zonedCouponValidity } from './coupon-validity';

export interface CouponValidationResult {
  valid: boolean;
  coupon?: Coupon;
  discountAmount: number;
  error?: string;
}

export interface CouponService {
  validateCoupon(
    code: string,
    tenantId: string,
    orderSubtotal: number,
    currencyCode?: CurrencyCode | string | null,
  ): Promise<CouponValidationResult>;
  claimUsage(couponId: string): Promise<boolean>;
  unclaimUsage(couponId: string): Promise<void>;
  releaseForCancelledOrder(orderId: string, tenantId: string): Promise<boolean>;
  recordRedemption(input: {
    tenantId: string;
    couponId: string;
    orderId: string;
    discountAmount: number;
  }): Promise<void>;
  createCoupon(
    tenantId: string,
    data: {
      code: string;
      discount_type: 'percentage' | 'fixed';
      discount_value: number;
      min_order_amount?: number | null;
      max_discount_amount?: number | null;
      valid_from?: string | null;
      valid_until?: string | null;
      max_uses?: number | null;
    },
  ): Promise<Coupon>;
  updateCoupon(
    couponId: string,
    tenantId: string,
    data: {
      code: string;
      discount_type: 'percentage' | 'fixed';
      discount_value: number;
      min_order_amount?: number | null;
      max_discount_amount?: number | null;
      valid_from?: string | null;
      valid_until?: string | null;
      max_uses?: number | null;
    },
  ): Promise<void>;
  deleteCoupon(couponId: string, tenantId: string): Promise<void>;
  listCoupons(tenantId: string): Promise<Coupon[]>;
  toggleActive(couponId: string, tenantId: string, newValue: boolean): Promise<void>;
}

/**
 * Coupon service - validates coupons and calculates discounts.
 *
 * Security: All validation is server-side. Client sends coupon code,
 * server verifies validity, calculates discount, and applies atomically.
 */
export function createCouponService(supabase: SupabaseClient): CouponService {
  return {
    /**
     * Validate a coupon code and calculate the discount amount.
     */
    async validateCoupon(
      code: string,
      tenantId: string,
      orderSubtotal: number,
      currencyCode?: CurrencyCode | string | null,
    ): Promise<CouponValidationResult> {
      // Reglage du restaurant (Parametres > Codes promo). Il n'etait lu nulle
      // part: un code actif restait accepte reglage coupe (audit d'equipe du
      // 2026-11-27, convive #41). Un seul point de passage pour la vitrine, les
      // commandes et la caisse. Lecture en echec = refus (echec ferme).
      const { data: tenantRow, error: tenantError } = await supabase
        .from('tenants')
        .select('enable_coupons')
        .eq('id', tenantId)
        .single();
      // Panne de lecture (autre que "aucune ligne") : erreur, pas un refus, pour
      // que le panier n'affiche pas un faux refus. Reste un echec ferme.
      if (tenantError && tenantError.code !== 'PGRST116') {
        logger.error('Coupon tenant lookup failed', { tenantId, code: tenantError.code });
        throw new ServiceError('Verification du code promo indisponible', 'INTERNAL');
      }
      if (!tenantRow?.enable_coupons) {
        return {
          valid: false,
          discountAmount: 0,
          error: "Ce restaurant n'accepte pas les codes promo",
        };
      }

      const { data: coupon, error } = await supabase
        .from('coupons')
        .select(
          'id, tenant_id, code, discount_type, discount_value, min_order_amount, max_discount_amount, valid_from, valid_until, max_uses, current_uses, is_active, created_at, updated_at',
        )
        .eq('tenant_id', tenantId)
        .eq('code', code.toUpperCase().trim())
        .eq('is_active', true)
        .single();

      // PGRST116 = aucune ligne : code inconnu. Toute autre erreur est une panne,
      // pas un refus : le panier garderait sinon un faux "code invalide".
      if (error && error.code !== 'PGRST116') {
        logger.error('Coupon lookup failed', { tenantId, code: error.code });
        throw new ServiceError('Verification du code promo indisponible', 'INTERNAL');
      }
      if (!coupon) {
        return { valid: false, discountAmount: 0, error: 'Code promo invalide' };
      }

      // Check validity period
      const now = new Date();
      if (coupon.valid_from && new Date(coupon.valid_from) > now) {
        return { valid: false, discountAmount: 0, error: "Ce code n'est pas encore valide" };
      }
      if (coupon.valid_until && new Date(coupon.valid_until) < now) {
        return { valid: false, discountAmount: 0, error: 'Ce code a expiré' };
      }

      // Check usage limit
      if (coupon.max_uses && coupon.current_uses >= coupon.max_uses) {
        return {
          valid: false,
          discountAmount: 0,
          error: "Ce code a atteint sa limite d'utilisation",
        };
      }

      // Check minimum order amount
      if (coupon.min_order_amount && orderSubtotal < coupon.min_order_amount) {
        return {
          valid: false,
          discountAmount: 0,
          error: `Commande minimum de ${coupon.min_order_amount.toLocaleString()} requise`,
        };
      }

      // Calculate discount
      // Discount is capped in two passes:
      // 1. First by max_discount_amount (coupon's own ceiling, e.g. "max 5000 XOF off")
      // 2. Then by orderSubtotal (discount cannot exceed the order value)
      // Both caps are necessary: (1) protects the merchant, (2) prevents negative totals.
      let discountAmount = 0;
      if (coupon.discount_type === 'fixed') {
        discountAmount = coupon.discount_value;
      } else {
        // Percentage
        discountAmount = (orderSubtotal * coupon.discount_value) / 100;
      }
      // F7: le plafond s'applique aux DEUX types. Il n'etait pose que dans la
      // branche pourcentage, donc un coupon fixe de 20 000 avec un plafond a
      // 5 000 appliquait bien 20 000. La perte restait bornee par le sous-total
      // (cap suivant), mais le plafond saisi par le restaurateur etait ignore -
      // il croyait avoir limite sa remise et ne l'avait pas fait.
      if (coupon.max_discount_amount) {
        discountAmount = Math.min(discountAmount, coupon.max_discount_amount);
      }

      // Never discount more than subtotal
      discountAmount = Math.min(discountAmount, orderSubtotal);
      // Round to the currency's smallest unit (audit H1: XAF/XOF zero-decimal).
      discountAmount = roundForCurrency(discountAmount, currencyCode);

      return { valid: true, coupon: coupon as Coupon, discountAmount };
    },

    /**
     * Atomically validate and increment coupon usage.
     * Returns true if the coupon was successfully claimed, false if limit reached.
     * This prevents race conditions where two concurrent orders both pass the check.
     */
    async claimUsage(couponId: string): Promise<boolean> {
      const { data, error } = await supabase.rpc('claim_coupon_usage', {
        p_coupon_id: couponId,
      });
      if (error) {
        logger.error('Failed to claim coupon usage', error);
        return false;
      }
      return data === true;
    },

    /**
     * Rollback a previously claimed coupon usage by decrementing current_uses.
     * Used when order creation fails after coupon was already claimed.
     */
    async unclaimUsage(couponId: string): Promise<void> {
      const { error } = await supabase.rpc('unclaim_coupon_usage', {
        p_coupon_id: couponId,
      });
      if (error) {
        logger.error('Failed to unclaim coupon usage', { couponId, error });
      }
    },

    /**
     * Give back the coupon of a CANCELLED order, once (audit B67). The
     * database function starts from the order: it locks it, checks it is
     * cancelled, that its coupon belongs to the same restaurant, and that it
     * was not given back yet (`orders.coupon_rendu_at`). Calling it again is
     * a no-op, so a failed attempt can safely be retried. Service role only:
     * pass the admin client. Never throws (logs), returns whether a use was
     * given back.
     */
    async releaseForCancelledOrder(orderId: string, tenantId: string): Promise<boolean> {
      // Typed against the generated schema: the call no longer compiles if the
      // function or its arguments change.
      type RendreCoupon = Database['public']['Functions']['rendre_coupon_commande'];
      const args: RendreCoupon['Args'] = { p_order_id: orderId, p_tenant_id: tenantId };
      const { data, error } = await supabase.rpc('rendre_coupon_commande', args);
      if (error) {
        logger.error('Coupon of a cancelled order NOT given back (retry is safe)', {
          orderId,
          tenantId,
          error,
        });
        return false;
      }
      return (data as RendreCoupon['Returns'] | null) === true;
    },

    /**
     * Append an auditable redemption record (audit H11): which coupon was
     * redeemed on which order, and for how much. The counter (claimUsage) remains
     * the enforcement; this is the audit trail. Best-effort - a failure here must
     * not fail the order, so it only logs.
     */
    async recordRedemption(input: {
      tenantId: string;
      couponId: string;
      orderId: string;
      discountAmount: number;
    }): Promise<void> {
      const { error } = await supabase.from('coupon_redemptions').insert({
        tenant_id: input.tenantId,
        coupon_id: input.couponId,
        order_id: input.orderId,
        discount_amount: input.discountAmount,
      });
      if (error) {
        logger.error('Failed to record coupon redemption', { ...input, error });
      }
    },

    /**
     * Create a new coupon for a tenant.
     */
    async createCoupon(
      tenantId: string,
      data: {
        code: string;
        discount_type: 'percentage' | 'fixed';
        discount_value: number;
        min_order_amount?: number | null;
        max_discount_amount?: number | null;
        valid_from?: string | null;
        valid_until?: string | null;
        max_uses?: number | null;
      },
    ): Promise<Coupon> {
      const validity = await zonedCouponValidity(
        supabase,
        tenantId,
        data.valid_from,
        data.valid_until,
      );
      const { data: coupon, error } = await supabase
        .from('coupons')
        .insert({
          tenant_id: tenantId,
          code: data.code.toUpperCase().trim(),
          discount_type: data.discount_type,
          discount_value: data.discount_value,
          min_order_amount: data.min_order_amount || 0,
          max_discount_amount: data.max_discount_amount || null,
          valid_from: validity.from || new Date().toISOString(),
          valid_until: validity.until || null,
          max_uses: data.max_uses || null,
          is_active: true,
          current_uses: 0,
        })
        .select(
          'id, tenant_id, code, discount_type, discount_value, min_order_amount, max_discount_amount, valid_from, valid_until, max_uses, current_uses, is_active, created_at, updated_at',
        )
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new ServiceError('Ce code promo existe déjà', 'CONFLICT');
        }
        throw new ServiceError('Erreur lors de la création du coupon', 'INTERNAL', error);
      }

      return coupon as Coupon;
    },

    /**
     * Update an existing coupon.
     */
    async updateCoupon(
      couponId: string,
      tenantId: string,
      data: {
        code: string;
        discount_type: 'percentage' | 'fixed';
        discount_value: number;
        min_order_amount?: number | null;
        max_discount_amount?: number | null;
        valid_from?: string | null;
        valid_until?: string | null;
        max_uses?: number | null;
      },
    ): Promise<void> {
      const validity = await zonedCouponValidity(
        supabase,
        tenantId,
        data.valid_from,
        data.valid_until,
      );
      // `count: 'exact'`: un UPDATE qui ne touche aucune ligne (coupon supprime
      // entre-temps, ou d'un autre restaurant) ne rend AUCUNE erreur.
      const { error, count } = await supabase
        .from('coupons')
        .update(
          {
            code: data.code.toUpperCase().trim(),
            discount_type: data.discount_type,
            discount_value: data.discount_value,
            min_order_amount: data.min_order_amount ?? null,
            max_discount_amount: data.max_discount_amount ?? null,
            valid_from: validity.from ?? null,
            valid_until: validity.until ?? null,
            max_uses: data.max_uses ?? null,
          },
          { count: 'exact' },
        )
        .eq('id', couponId)
        .eq('tenant_id', tenantId);

      if (error) {
        if (error.code === '23505') {
          throw new ServiceError('Ce code promo existe déjà', 'CONFLICT');
        }
        throw new ServiceError('Erreur lors de la mise à jour du coupon', 'INTERNAL', error);
      }
      if (count === 0) throw new ServiceError('Coupon introuvable', 'NOT_FOUND');
    },

    /**
     * Delete a coupon.
     */
    async deleteCoupon(couponId: string, tenantId: string): Promise<void> {
      const { error, count } = await supabase
        .from('coupons')
        .delete({ count: 'exact' })
        .eq('id', couponId)
        .eq('tenant_id', tenantId);

      if (error) {
        throw new ServiceError('Erreur lors de la suppression', 'INTERNAL', error);
      }
      if (count === 0) throw new ServiceError('Coupon introuvable', 'NOT_FOUND');
    },

    /**
     * List all coupons for a tenant, newest first.
     */
    async listCoupons(tenantId: string): Promise<Coupon[]> {
      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new ServiceError('Erreur lors du chargement', 'INTERNAL', error);
      }
      return (data || []) as Coupon[];
    },

    /**
     * Toggle the is_active flag on a coupon.
     */
    async toggleActive(couponId: string, tenantId: string, newValue: boolean): Promise<void> {
      const { error, count } = await supabase
        .from('coupons')
        .update({ is_active: newValue }, { count: 'exact' })
        .eq('id', couponId)
        .eq('tenant_id', tenantId);

      if (error) {
        throw new ServiceError('Erreur lors de la mise à jour', 'INTERNAL', error);
      }
      if (count === 0) throw new ServiceError('Coupon introuvable', 'NOT_FOUND');
    },
  };
}
