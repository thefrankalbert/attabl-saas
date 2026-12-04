import { NextResponse } from 'next/server';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createCouponService } from '@/services/coupon.service';
import { orderLimiter, orderIpLimiter, getClientIp } from '@/lib/rate-limit';
import { rateLimitSubject } from '@/lib/rate-limit-subject';
import { verifyOrigin } from '@/lib/csrf';
import { validateCouponSchema } from '@/lib/validations/coupon.schema';
import { getTranslations } from 'next-intl/server';
import { logger } from '@/lib/logger';

// Fallback translations for API routes where locale may not be resolved
const FALLBACK_ERRORS: Record<string, string> = {
  rateLimited: 'Trop de requetes. Reessayez plus tard.',
  tenantNotIdentified: 'Tenant non identifie',
  tenantNotFound: 'Restaurant non trouve',
  invalidRequestBody: 'Corps de requete invalide',
  invalidData: 'Donnees invalides',
  validationError: 'Erreur de validation',
};

async function getT() {
  try {
    return await getTranslations('errors');
  } catch {
    return (key: string) => FALLBACK_ERRORS[key] || key;
  }
}

export async function POST(request: Request) {
  let t: (key: string) => string;
  try {
    t = await getT();
  } catch (initError) {
    logger.error('Coupon validate API: failed to initialize translations', initError);
    t = (key: string) => FALLBACK_ERRORS[key] || key;
  }
  try {
    const originErr = verifyOrigin(request);
    if (originErr) return originErr;

    // 1. Rate limiting (D8) : filet par (IP, restaurant) ET limite par
    // (restaurant, appareil), une fois le restaurant connu. Les deux doivent
    // passer : toute une salle sort par la meme IP de Wi-Fi. Cles PREFIXEES
    // 'coupon-validate:' : compteurs propres, distincts de ceux de la
    // creation de commande.
    const ip = getClientIp(request);
    const rateLimited = () =>
      NextResponse.json(
        { valid: false, error: t('rateLimited') },
        { status: 429, headers: { 'Retry-After': '60' } },
      );

    // 2. Parse body first (may contain tenantSlug fallback)
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ valid: false, error: t('invalidRequestBody') }, { status: 400 });
    }

    const parseResult = validateCouponSchema.safeParse(body);
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message ?? t('invalidData');
      return NextResponse.json({ valid: false, error: firstError }, { status: 400 });
    }

    const { code, subtotal, tenantSlug: bodyTenantSlug } = parseResult.data;

    // 3. Resolve tenant: prefer middleware header (production subdomain routing),
    //    fall back to body tenantSlug (localhost dev without subdomain).
    //    Coupon validation is a public, read-only endpoint (no user data, just checks
    //    whether a code exists for a tenant) so trusting the client slug here is OK.
    const headersList = await headers();
    const tenantSlug = readTenantSlug(headersList).slug || bodyTenantSlug;

    if (!tenantSlug) {
      // Mask this internal error with a generic "invalid code" message for users
      return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 400 });
    }
    if (!(await orderIpLimiter.check(`coupon-validate:${ip}:${tenantSlug}`)).success)
      return rateLimited();
    const subject = rateLimitSubject(parseResult.data.device_id, ip);
    if (!(await orderLimiter.check(`coupon-validate:${tenantSlug}:${subject}`)).success)
      return rateLimited();

    // Resolution du tenant: client ANON + RPC security-definer, aucun contournement
    // de RLS. C'est une donnee publique (un slug de restaurant).
    const supabase = await createClient();

    const { data: tenantRows, error: tenantError } = await supabase.rpc('get_tenant_by_slug', {
      p_slug: tenantSlug,
    });
    const tenant = Array.isArray(tenantRows) ? tenantRows[0] : null;

    if (tenantError || !tenant) {
      // Same masking
      return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 404 });
    }

    // 4. Validation du coupon avec le tenantId derive cote serveur.
    //
    // Le client de LECTURE des coupons est le client admin, et c'est deliberé.
    // Cette route s'appuyait sur la policy "Public can validate active coupons",
    // qui rendait TOUTE la table lisible par un anonyme - c'est le constat DB-06:
    // n'importe qui pouvait enumerer les campagnes promo de tous les restaurants
    // (codes, montants, plafonds) avec la seule cle anon presente dans le bundle.
    // La migration 20260731000500 supprime cette policy; sans ce changement, la
    // saisie d'un code promo en caisse cesserait de fonctionner le jour ou elle
    // est appliquee.
    //
    // Valider cote serveur ne rouvre pas l'enumeration: la route ne repond que
    // par valide/invalide pour un code EXACT, elle est bornee par `orderLimiter`
    // et exige une origine legitime (verifyOrigin ci-dessus). C'est le meme
    // patron que /api/orders, qui valide deja le coupon avec le client admin.
    const couponService = createCouponService(createAdminClient());
    const result = await couponService.validateCoupon(code, tenant.id, subtotal, tenant.currency);

    // Reponse reduite a ce que le panier et la caisse utilisent. La fiche
    // complete (plafond, nombre d'utilisations, dates) renseignait un anonyme
    // sur le budget restant de la campagne de n'importe quel restaurant.
    const { coupon, ...verdict } = result;
    return NextResponse.json({
      ...verdict,
      ...(coupon
        ? {
            coupon: {
              id: coupon.id,
              code: coupon.code,
              discount_type: coupon.discount_type,
              discount_value: coupon.discount_value,
            },
          }
        : {}),
    });
  } catch (error: unknown) {
    // Mask internal error details from the client - log the real message
    // server-side only. Raw error.message can leak DB errors, timeouts, etc.
    logger.error('Coupon validate unexpected error', error);
    return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 400 });
  }
}
