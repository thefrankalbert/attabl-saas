import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PermissionLevels } from '@/lib/permissions';
import { isMerchantMethod, MERCHANT_ONLY_MESSAGE } from '@/lib/payments/methods';
import { createManagerCodeService } from '@/services/manager-code.service';
import { ServiceError } from '@/services/errors';

/**
 * Refus METIER definitif d'un coupon a la caisse : 422 et non 403. La file hors
 * ligne rejoue un 401/403 (session expiree pendant une coupure, voir
 * classifyStatus de src/lib/offline/outbox-replay.ts), mais un coupon sans
 * validation valide sera refuse a chaque rejeu : en 403, la vente tournait en
 * boucle dans la file. En 422, elle est rendue au caissier avec le message.
 */
const COUPON_REFUSED_STATUS = 422;

interface PosMoneyGateInput {
  levels: PermissionLevels;
  paymentMethod?: string | null;
  tipAmount?: number | null;
  couponCode?: string | null;
  discountAutorisation?: string | null;
}

/**
 * ENCAISSER A LA CAISSE = `orders.pay`, pas seulement `orders.take`.
 *
 * Decision du proprietaire (2026-11-09) puis lot 3 (F.4) : controles SEPARES,
 * avec chacun son message.
 *  - Moyen de paiement et pourboire : `orders.pay` entier, tout moyen ;
 *    `orders.pay` borne (serveur), le mobile money declare SEULEMENT (Wave,
 *    Orange Money, MTN, Free). La base le reverifie (`record_tender`, auteur
 *    nomme borne).
 *  - Coupon : c'est une remise. `orders.discount` entier, ou borne AVEC
 *    l'autorisation d'un responsable (`discount_autorisation`), consommee par
 *    `consumePosCouponOverride` avec le client DE L'EMPLOYE avant la
 *    reservation du coupon. La commande etant creee par la cle de service,
 *    c'est la route qui exige l'autorisation ; la base garantit qu'elle est
 *    valide et ne sert qu'une fois (F.11 point 4).
 *
 * Rend la reponse de refus, ou null si la vente peut continuer. A appeler AVANT
 * le rejeu hors ligne, qui rappelle aussi applyPosPayment.
 */
export function checkPosMoneyGates(input: PosMoneyGateInput): NextResponse | null {
  const { levels, paymentMethod, tipAmount, couponCode, discountAutorisation } = input;
  if (paymentMethod || (tipAmount ?? 0) > 0) {
    const payLevel = levels['orders.pay'];
    if (!payLevel) {
      return NextResponse.json(
        {
          error: "Votre poste ne permet pas d'encaisser. Envoyez la commande sans paiement.",
          definitif: true,
        },
        { status: 403 },
      );
    }
    if (payLevel === 'limited' && (!paymentMethod || !isMerchantMethod(paymentMethod))) {
      return NextResponse.json({ error: MERCHANT_ONLY_MESSAGE, definitif: true }, { status: 403 });
    }
  }
  if (couponCode) {
    const discountLevel = levels['orders.discount'];
    if (!discountLevel) {
      return NextResponse.json(
        {
          error:
            "Votre poste ne permet pas d'appliquer un coupon. Envoyez la commande sans coupon.",
          definitif: true,
        },
        { status: 403 },
      );
    }
    if (discountLevel === 'limited' && !discountAutorisation) {
      return NextResponse.json(
        { error: "Un coupon demande la validation d'un responsable : saisissez son code." },
        { status: COUPON_REFUSED_STATUS },
      );
    }
  }
  return null;
}

/**
 * Lot 3 : coupon d'un poste borne. L'autorisation est consommee avec le client
 * DE L'EMPLOYE (la base verifie demandeur = appelant, acte, coupon,
 * expiration, usage unique), AVANT la reservation du coupon.
 *
 * ECART CONNU (docs/roles-personnel/ecarts-lot3.md, 2.8) : cette consommation
 * n'est PAS dans la transaction qui cree la commande (creee ensuite par la cle
 * de service). Si la creation echoue apres, l'autorisation est perdue : le
 * rejeu recoit ce refus en 422, classe definitif par la file hors ligne, avec
 * un message qui dit de refaire la vente avec un nouveau code.
 *
 * Rend la reponse de refus, ou null si l'autorisation a ete consommee.
 */
export async function consumePosCouponOverride(
  memberSupabase: SupabaseClient,
  tenantId: string,
  autorisationId: string,
  couponId: string,
): Promise<NextResponse | null> {
  try {
    await createManagerCodeService(memberSupabase).consumeCouponOverride(
      tenantId,
      autorisationId,
      couponId,
    );
    return null;
  } catch (err) {
    // Panne (pas un refus de la base): 503 non marque, la vente reste en file.
    if (err instanceof ServiceError && err.code === 'INTERNAL') {
      return NextResponse.json(
        { error: 'Service momentanément indisponible, nouvel essai automatique' },
        { status: 503 },
      );
    }
    if (err instanceof ServiceError) {
      return NextResponse.json(
        {
          error:
            "Validation du responsable expirée ou déjà utilisée. Cette vente n'est pas partie : refaites-la avec un nouveau code.",
          code: 'AUTORISATION_INVALIDE',
        },
        { status: COUPON_REFUSED_STATUS },
      );
    }
    throw err;
  }
}
