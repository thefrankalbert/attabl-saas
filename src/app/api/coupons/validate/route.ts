import { NextResponse } from 'next/server';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createCouponService } from '@/services/coupon.service';
import {
  couponValidateLimiter,
  couponValidateIpLimiter,
  couponValidateUnprovenLimiter,
  getClientIp,
} from '@/lib/rate-limit';
import { rateLimitSubject } from '@/lib/rate-limit-subject';
import { verifyOrigin } from '@/lib/csrf';
import { validateCouponSchema } from '@/lib/validations/coupon.schema';
import { getTranslations } from 'next-intl/server';
import { logger } from '@/lib/logger';

// Fallback translations for API routes where locale may not be resolved
const FALLBACK_ERRORS: Record<string, string> = {
  rateLimited: 'Trop de requêtes. Réessayez plus tard.',
  tenantNotIdentified: 'Tenant non identifié',
  tenantNotFound: 'Restaurant non trouve',
  invalidRequestBody: 'Corps de requête invalide',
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
    // passer : toute une salle sort par la meme IP de Wi-Fi. Limiteurs
    // propres et FAIL-CLOSED, distincts de ceux de la creation de commande.
    const ip = getClientIp(request);
    const rateLimited = () =>
      NextResponse.json(
        { valid: false, error: t('rateLimited') },
        { status: 429, headers: { 'Retry-After': '60' } },
      );

    // 2. Corps de la requete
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

    const { code, subtotal } = parseResult.data;

    // 3. Le restaurant vient du header pose par le proxy, jamais du corps (audit
    //    L4-B3). Deux provenances, que `readTenantSlug` distingue:
    //    - de CONFIANCE (`x-tenant-slug`): sous-domaine, domaine personnalise ou
    //      chemin /sites/<slug>. C'est le cas de tous les clients en production.
    //    - INDICE (`x-tenant-slug-hint`): sur attabl.com, le proxy tire le slug du
    //      `Referer` des appels /api/ venant d'une page /sites/<slug>/. Un client
    //      hors navigateur peut forger ce Referer et viser le restaurant de son
    //      choix. Il n'obtient qu'un verdict valide/invalide pour un code EXACT,
    //      donnee deja accessible a quiconque ouvre la page publique du restaurant,
    //      mais sans borne il pourrait sonder tous les restaurants: ce chemin passe
    //      donc par un limiteur supplementaire par IP, fail-closed.
    const headersList = await headers();
    const { slug: tenantSlug, trusted } = readTenantSlug(headersList);

    if (!tenantSlug) {
      // Mask this internal error with a generic "invalid code" message for users
      return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 400 });
    }
    if (!trusted && !(await couponValidateUnprovenLimiter.check(ip)).success) return rateLimited();
    if (!(await couponValidateIpLimiter.check(`${ip}:${tenantSlug}`)).success) return rateLimited();
    const subject = rateLimitSubject(parseResult.data.device_id, ip);
    if (!(await couponValidateLimiter.check(`${tenantSlug}:${subject}`)).success)
      return rateLimited();

    // Resolution du tenant: client ANON + RPC security-definer, aucun contournement
    // de RLS. C'est une donnee publique (un slug de restaurant).
    const supabase = await createClient();

    const { data: tenantRows, error: tenantError } = await supabase.rpc('get_tenant_by_slug', {
      p_slug: tenantSlug,
    });
    const tenant = Array.isArray(tenantRows) ? tenantRows[0] : null;

    // Lecture en echec : pas de verdict (503), le panier garde le coupon. Seul un
    // restaurant introuvable est un vrai refus (404).
    if (tenantError) {
      logger.error('Coupon validate tenant lookup failed', { code: tenantError.code });
      return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 503 });
    }
    if (!tenant) {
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
    // par valide/invalide pour un code EXACT, elle est bornee par `couponValidateLimiter` (fail-closed)
    // et exige une origine legitime (verifyOrigin ci-dessus). C'est le meme
    // patron que /api/orders, qui valide deja le coupon avec le client admin.
    const couponService = createCouponService(createAdminClient());
    const result = await couponService.validateCoupon(code, tenant.id, subtotal, tenant.currency);

    // Reponse reduite a ce que le panier et la caisse utilisent. La fiche
    // complete (plafond, nombre d'utilisations, dates) renseignait un anonyme
    // sur le budget restant de la campagne de n'importe quel restaurant.
    // Lecture en echec (#664) : pas de verdict. 503 comme une panne, pour que
    // le panier garde le coupon au lieu d'afficher un faux "code invalide".
    if (result.indisponible) {
      return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 503 });
    }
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
    // 503 : pas de verdict (panne). Le panier garde alors le coupon (PC-02) ;
    // la caisse ne lit que `valid` et affiche le meme message qu'avant.
    return NextResponse.json({ valid: false, error: 'Code promo invalide' }, { status: 503 });
  }
}
