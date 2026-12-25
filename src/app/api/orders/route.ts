import { createAdminClient } from '@/lib/supabase/admin';
import { restaurantUnknownResponse } from '@/lib/auth/restaurant-inconnu';
import { readTenantSlug } from '@/lib/auth/tenant-header';
import { NextResponse, after } from 'next/server';
import { headers } from 'next/headers';
import { logger } from '@/lib/logger';
import { createOrderSchema } from '@/lib/validations/order.schema';
import { rateLimitSubject } from '@/lib/rate-limit-subject';
import {
  orderLimiter,
  orderIpLimiter,
  unprovenOrderIpLimiter,
  untrustedOrderLimiter,
  couponClaimLimiter,
  couponClaimIpLimiter,
  getClientIp,
} from '@/lib/rate-limit';
import { createOrderService } from '@/services/order.service';
import { createCouponService } from '@/services/coupon.service';
import { calculateOrderTotal } from '@/lib/pricing/tax';
import { ServiceError, serviceErrorToStatus } from '@/services/errors';
import { canAccessFeature, getPlanLimits } from '@/lib/plans/features';
import { assertOrderFeaturesAllowed } from '@/services/plan-enforcement.service';
import type { SubscriptionPlan, SubscriptionStatus } from '@/types/billing';
import { verifyOrigin } from '@/lib/csrf';
import {
  FALLBACK_ERRORS,
  getT,
  scheduleOrderNotification,
  scheduleTriggerEmails,
  markFirstGuestOrder,
} from './route.helpers';
import { scheduleDestock } from './schedule-destock';
import { checkDineInTable, type DineInTableProblem } from '@/services/order/dine-in-table';

const TABLE_PROBLEM_MESSAGE: Record<DineInTableProblem, string> = {
  TABLE_REQUIRED: 'tableRequired',
  UNKNOWN_TABLE: 'unknownTable',
  TABLE_TOKEN_MISSING: 'tableTokenMissing',
  TABLE_TOKEN_INVALID: 'tableTokenInvalid',
  TABLE_TOKEN_UNAVAILABLE: 'tableTokenUnavailable',
};

/**
 * Secret de signature des QR absent : aucune commande sur place par QR ne peut
 * etre prouvee. Journalise UNE fois par instance (Sentry), pas a chaque
 * commande refusee.
 */
let signingSecretMissingLogged = false;
function logMissingSigningSecretOnce(): void {
  if (signingSecretMissingLogged) return;
  signingSecretMissingLogged = true;
  logger.error('QR_TABLE_SIGNING_SECRET absent: commandes sur place par QR refusees');
}

export async function POST(request: Request) {
  let t: (key: string) => string;
  try {
    t = await getT();
  } catch (initError) {
    logger.error('Order API: failed to initialize translations', initError);
    t = (key: string) => FALLBACK_ERRORS[key] || key;
  }
  try {
    // 0. CSRF origin check (public POST endpoint)
    const originError = verifyOrigin(request);
    if (originError) return originError;

    const headersList = await headers();
    const { slug: tenantSlug, trusted } = readTenantSlug(headersList);

    if (!tenantSlug) {
      return restaurantUnknownResponse(t('tenantNotIdentified'));
    }

    // 1. ORDER-SPAM, filet par (IP, tenant), AVANT de lire le corps. Le seuil
    // historique (20/min) s'applique a l'APPAREIL plus bas (D8, audit
    // 2026-12-03): une salle entiere sort par une seule IP de Wi-Fi.
    const ip = getClientIp(request);
    const identifier = `${ip}:${tenantSlug}`;
    const { success: allowed } = await orderIpLimiter.check(identifier);
    if (!allowed) {
      return NextResponse.json(
        { error: t('rateLimited') },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    // Quand le tenant ne vient PAS d'une source serveur (sous-domaine, domaine
    // custom, chemin /sites/), il ne peut venir que du `Referer` - forgeable.
    // C'est le seul chemin qu'emprunte l'attaque, et aucun convive normal n'y
    // passe. On le borne donc beaucoup plus serre, en plus de la limite ci-dessus.
    if (!trusted) {
      const { success: untrustedAllowed } = await untrustedOrderLimiter.check(identifier);
      if (!untrustedAllowed) {
        logger.warn('ORDER-SPAM: rafale de commandes sans tenant de confiance', {
          tenantSlug,
        });
        return NextResponse.json(
          { error: t('rateLimited') },
          { status: 429, headers: { 'Retry-After': '3600' } },
        );
      }
    }

    // 2. Parse and validate input with Zod
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: t('invalidRequestBody') }, { status: 400 });
    }

    const parseResult = createOrderSchema.safeParse(body);
    if (!parseResult.success) {
      const errors = parseResult.error.issues.map((issue) => issue.message);
      return NextResponse.json({ error: t('invalidOrderData'), details: errors }, { status: 400 });
    }

    // D8: 20 commandes par minute et par (tenant, appareil), l'IP a defaut
    // d'identifiant d'appareil (ancien client, file hors ligne d'avant).
    const subject = rateLimitSubject(parseResult.data.device_id, ip);
    const { success: deviceAllowed } = await orderLimiter.check(`${tenantSlug}:${subject}`);
    if (!deviceAllowed) {
      return NextResponse.json(
        { error: t('rateLimited') },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    // 3. Execute order creation via service
    // Use admin client for the entire order flow. The orders API is public
    // (anonymous customers), so the server Supabase client (which depends on
    // cookies/session) fails with "fetch failed" in Vercel serverless context.
    // All validation (tenant, items, prices) is done server-side regardless.
    const adminSupabase = createAdminClient();
    const orderService = createOrderService(adminSupabase);

    // validateTenant now returns tenant config in a single DB round-trip (Optimization #2)
    const tenant = await orderService.validateTenant(tenantSlug);
    const tenantId = tenant.id;

    const {
      items,
      notes,
      tableNumber,
      customerName,
      customerPhone,
      service_type,
      room_number,
      delivery_address,
      coupon_code,
      display_currency,
      tip_amount,
      client_request_id,
      table_token,
    } = parseResult.data;

    // Plan gate: reject paid service modes (delivery/room service), tips, and a
    // secondary display currency the tenant's plan does not include. A crafted
    // storefront POST could otherwise set service_type=delivery on a Starter plan.
    // Throws ServiceError('UNAUTHORIZED') -> mapped to 403 by the catch below.
    assertOrderFeaturesAllowed(
      getPlanLimits(
        tenant.subscription_plan as SubscriptionPlan | null,
        tenant.subscription_status as SubscriptionStatus | null,
        tenant.trial_ends_at as string | null,
      ),
      { service_type, tip_amount, display_currency },
      tenant.currency || 'XAF',
    );

    // Idempotency: if this order was already created (offline replay), return it
    // unchanged BEFORE any side effect (coupon claim, order creation) AND before
    // the table check: a replay of an order already accepted must get its
    // deduplicated answer even if its QR was renewed since.
    if (client_request_id) {
      const existing = await orderService.findOrderByClientRequestId(tenantId, client_request_id);
      if (existing) {
        return NextResponse.json({
          success: true,
          orderId: existing.orderId,
          orderNumber: existing.orderNumber,
          total: existing.total,
          message: t('orderSuccess'),
          deduplicated: true,
          awaitingValidation: existing.awaitingValidation === true,
        });
      }
    }

    // C-009/C-061: sur place = une vraie table de ce restaurant.
    // D5: et le jeton signe du QR de cette table, pour toute table annoncee.
    const tableProblem = await checkDineInTable(
      adminSupabase,
      tenantId,
      service_type,
      tableNumber,
      { token: table_token },
    );
    if (tableProblem === 'TABLE_TOKEN_UNAVAILABLE') logMissingSigningSecretOnce();
    // A emporter : une table non prouvee par le QR n'est pas imprimee sur le
    // ticket, la commande passe sans elle (constat 7 de la revue).
    const unprovenTakeaway =
      service_type !== 'dine_in' && !!tableProblem && tableProblem.startsWith('TABLE_TOKEN_');
    // The value checked above is the one recorded and sent to the kitchen.
    const orderTable = unprovenTakeaway ? undefined : tableNumber?.trim() || undefined;
    if (tableProblem && !unprovenTakeaway) {
      return NextResponse.json(
        { error: t(TABLE_PROBLEM_MESSAGE[tableProblem]), code: tableProblem },
        { status: 400 },
      );
    }
    // D5: reglage du restaurant "les commandes QR attendent un serveur".
    // S2 (audit securite 2026-12-04): seule une table prouvee par son QR signe
    // atteste la presence (orderTable n'est defini que dans ce cas). Une
    // commande sans table prouvee (a emporter, livraison, chambre) partait
    // directement en cuisine pour n'importe quel restaurant, depuis n'importe
    // ou: elle attend desormais un serveur, sauf si le restaurant a choisi
    // "Envoyer directement en cuisine les commandes a emporter".
    const presenceProven = !!orderTable;
    // C2 (contre-audit 2026-12-04): sans table prouvee, plafond par adresse
    // plus bas (10 par minute et par restaurant au lieu de 30).
    if (!presenceProven) {
      const { success: unprovenAllowed } = await unprovenOrderIpLimiter.check(identifier);
      if (!unprovenAllowed) {
        return NextResponse.json(
          { error: t('rateLimited') },
          { status: 429, headers: { 'Retry-After': '60' } },
        );
      }
    }
    const awaitingValidation =
      tenant.qr_orders_require_validation === true ||
      (!presenceProven && tenant.takeaway_orders_direct_to_kitchen !== true);

    const { validatedTotal, verifiedPrices, verifiedLabels, categoryIds, itemCategoryMap } =
      await orderService.validateOrderItems(tenantId, items);

    // 3b. Determine preparation zone + validate coupon in parallel (Optimization #3)
    const couponService = createCouponService(adminSupabase);
    const [zoneResult, couponValidation] = await Promise.all([
      orderService.determinePreparationZone(tenantId, categoryIds),
      coupon_code
        ? couponService.validateCoupon(coupon_code, tenantId, validatedTotal, tenant?.currency)
        : Promise.resolve(null),
    ]);

    const { orderZone: preparationZone, categoryZoneMap } = zoneResult;

    // Build per-item preparation zone map (menu_item_id -> zone)
    const itemPreparationZones = new Map<string, 'kitchen' | 'bar' | 'both'>();
    for (const item of items) {
      const catId = itemCategoryMap.get(item.id);
      const zone = catId ? categoryZoneMap.get(catId) : undefined;
      itemPreparationZones.set(item.id, zone || 'kitchen');
    }

    // 4. Process coupon validation result
    let discountAmount = 0;
    let couponResult: { couponId?: string } | null = null;

    if (coupon_code && couponValidation) {
      if (!couponValidation.valid) {
        return NextResponse.json(
          { error: couponValidation.error || t('invalidCoupon') },
          { status: 400 },
        );
      }
      discountAmount = couponValidation.discountAmount;
      couponResult = { couponId: couponValidation.coupon?.id };
    }

    // 6. Calculate pricing breakdown
    const pricing = calculateOrderTotal(
      validatedTotal,
      {
        tax_rate: tenant?.tax_rate || 0,
        service_charge_rate: tenant?.service_charge_rate || 0,
        enable_tax: tenant?.enable_tax || false,
        enable_service_charge: tenant?.enable_service_charge || false,
      },
      discountAmount,
      tenant?.currency,
    );

    // 7. Atomically claim coupon usage BEFORE order creation to prevent double-spend
    if (couponResult?.couponId) {
      // ORDER-SPAM. Le point exact ou le dommage devient IRREVERSIBLE: claimUsage
      // incremente le budget du coupon, et rien ne le rend au restaurateur.
      //
      // La garde vit ici plutot qu'a l'entree de la route parce que c'est ici que
      // se joue le seul dommage qu'on ne peut pas defaire. Une commande fantome
      // s'annule en cuisine; une campagne promo videe la nuit, non. Et posee ici,
      // elle ne coute rien au convive qui commande sans code promo, c'est-a-dire
      // l'immense majorite.
      //
      // La cle inclut le COUPON: viser trois coupons differents ne donne pas
      // trois fois le quota du meme, et un attaquant doit deviner chaque code
      // separement. Elle inclut le tenant: un code `BIENVENUE` chez A et chez B
      // sont deux campagnes distinctes. Elle porte l'IDENTIFIANT du coupon
      // resolu, pas le texte saisi: le code est valide sans tenir compte de la
      // casse, donc "PROMO", "Promo" et "promo" donnaient trois quotas.
      //
      // D8 (audit 2026-12-03): le seuil de 3/h vise le couple (code, APPAREIL),
      // plus l'IP seule: la 4e table d'une salle sur le meme Wi-Fi n'est plus
      // refusee. Le filet par IP (6/h) borne un script qui change d'appareil.
      const claimIdentifier = `${tenantSlug}:${couponResult.couponId}:${subject}`;
      const claimIpIdentifier = `${ip}:${tenantSlug}:${couponResult.couponId}`;
      const [{ success: claimAllowed }, { success: claimIpAllowed }] = await Promise.all([
        couponClaimLimiter.check(claimIdentifier),
        couponClaimIpLimiter.check(claimIpIdentifier),
      ]);
      if (!claimAllowed || !claimIpAllowed) {
        logger.warn('ORDER-SPAM: rafale de reclamations sur un code promo', {
          tenantSlug,
        });
        return NextResponse.json(
          { error: t('rateLimited') },
          { status: 429, headers: { 'Retry-After': '3600' } },
        );
      }

      let claimed: boolean;
      try {
        claimed = await couponService.claimUsage(couponResult.couponId);
      } catch (claimError) {
        // Panne (pas un coupon epuise): message traduit, le convive reessaie.
        if (claimError instanceof ServiceError) {
          return NextResponse.json({ error: t('couponUnavailable') }, { status: 500 });
        }
        throw claimError;
      }
      if (!claimed) {
        return NextResponse.json({ error: t('invalidCoupon') }, { status: 400 });
      }
    }

    // A paid table never marked served frees itself after a delay: run that
    // rule now so this order opens a NEW session instead of joining the old
    // bill (owner decision 2026-11-15). Best-effort, never blocks the order.
    if (service_type === 'dine_in' && orderTable) {
      await orderService.releaseStaleSessions(tenantId, orderTable);
    }

    // 8. Create order with all fields (rollback coupon usage on failure)
    let result;
    try {
      result = await orderService.createOrderWithItems({
        tenantId,
        items,
        total: pricing.total,
        tableNumber: orderTable,
        customerName,
        customerPhone,
        notes,
        service_type,
        room_number,
        delivery_address,
        subtotal: pricing.subtotal,
        tax_amount: pricing.taxAmount,
        service_charge_amount: pricing.serviceChargeAmount,
        discount_amount: pricing.discountAmount,
        tip_amount: tip_amount ?? 0,
        coupon_id: couponResult?.couponId,
        // F2: la devise de COMPTABILISATION est celle du tenant, jamais la
        // preference d'affichage du client (stockee en localStorage et envoyee
        // dans le corps). Le montant est calcule plus haut avec `tenant.currency`
        // par calculateOrderTotal; le passer ensuite en EUR faisait convertir
        // 5 000 XAF en 500 000 unites mineures, relues 5 000,00 EUR a
        // l'encaissement - soit environ 3,3 millions XAF pour une addition de
        // 5 000. `display_currency` du corps reste valide par le plan juste
        // au-dessus (assertOrderFeaturesAllowed), il ne sert plus qu'a cela.
        display_currency: tenant?.currency ?? 'XAF',
        verifiedPrices,
        verifiedLabels,
        preparation_zone: preparationZone,
        itemPreparationZones,
        clientRequestId: client_request_id,
        // D5: reglage du restaurant "les commandes QR attendent un serveur".
        awaitingValidation,
      });
    } catch (orderError) {
      // Rollback coupon usage if order creation fails
      if (couponResult?.couponId) {
        try {
          await couponService.unclaimUsage(couponResult.couponId);
        } catch (unclaimError) {
          logger.error('CRITICAL: Failed to unclaim coupon after order failure', unclaimError, {
            couponId: couponResult.couponId,
          });
        }
      }
      throw orderError;
    }

    // Concurrent replay deduped at the DB unique index: the winning request
    // already created this order and ran every side effect. Undo the coupon
    // claim we made above (the deduped result is a success, so the catch that
    // unclaims never fired) and skip notifications/destock.
    if (result.deduplicated) {
      if (couponResult?.couponId) {
        try {
          await couponService.unclaimUsage(couponResult.couponId);
        } catch (unclaimError) {
          logger.error('Failed to unclaim coupon after dedup', unclaimError, {
            couponId: couponResult.couponId,
          });
        }
      }
      return NextResponse.json({
        success: true,
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        total: result.total,
        message: t('orderSuccess'),
        deduplicated: true,
        awaitingValidation,
      });
    }

    // 8b. Record an auditable coupon redemption (audit H11). The counter was
    // already claimed before insert; this appends the who/which/how-much record.
    // Only for a freshly-created (non-deduplicated) order with a coupon.
    const redeemedCouponId = couponResult?.couponId;
    if (redeemedCouponId) {
      const redeemedOrderId = result.orderId;
      after(() =>
        couponService.recordRedemption({
          tenantId,
          couponId: redeemedCouponId,
          orderId: redeemedOrderId,
          discountAmount: pricing.discountAmount,
        }),
      );
    }

    // 9. Create in-app notification for admins.
    scheduleOrderNotification(adminSupabase, {
      tenantId,
      tenantSlug,
      tableNumber: orderTable,
      itemsCount: items.length,
      orderId: result.orderId,
      awaitingValidation,
    });

    // 10. Behavioral email triggers.
    scheduleTriggerEmails(adminSupabase, { tenantId, tenantSlug });
    markFirstGuestOrder(adminSupabase, tenantId);

    // 11. Auto-destock inventory (non-blocking - order succeeds even if destock fails)
    const hasInventory = canAccessFeature(
      'canAccessInventory',
      tenant?.subscription_plan as SubscriptionPlan | null,
      tenant?.subscription_status as SubscriptionStatus | null,
      tenant?.trial_ends_at as string | null,
    );
    // D5: une commande a valider ne consomme le stock qu'a sa validation
    // (actionValidateQrOrder) ; refusee, elle ne consomme rien.
    if (hasInventory && !awaitingValidation) {
      scheduleDestock(adminSupabase, {
        orderId: result.orderId,
        tenantId,
        channel: 'convive',
      });
    }

    return NextResponse.json({
      success: true,
      orderId: result.orderId,
      orderNumber: result.orderNumber,
      total: result.total,
      message: t('orderSuccess'),
      awaitingValidation,
    });
  } catch (error) {
    if (error instanceof ServiceError) {
      if (error.details) {
        logger.error('Order ServiceError details', { code: error.code, details: error.details });
      }
      return NextResponse.json(
        {
          error: error.message,
          // Quel article corriger. Pas pour une erreur interne: `details` y porte
          // l'erreur brute de la base (meme regle que /api/orders/preview).
          ...(error.code === 'VALIDATION' ? { details: error.details } : {}),
        },
        { status: serviceErrorToStatus(error.code) },
      );
    }
    // Log the error object (Sentry captures the full stack automatically).
    // Do NOT log raw stack traces as structured JSON fields - they leak file
    // paths and internal structure in log aggregators.
    const errMsg = error instanceof Error ? error.message : String(error);
    logger.error('Order creation error', error, { message: errMsg });
    return NextResponse.json({ error: t('serverError') }, { status: 500 });
  }
}
