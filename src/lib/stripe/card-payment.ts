import { NextResponse } from 'next/server';

/**
 * Le paiement par carte n'est ouvert que si Stripe encaisse de VRAI argent.
 *
 * En production avec une cle de TEST (sk_test_ / rk_test_), la carte 4242 de
 * Stripe passe, le webhook recoit un evenement signe et active l'abonnement:
 * un restaurant reel s'abonnait sans rien payer. Hors production (local,
 * previews), la cle de test reste le cas normal et la caisse reste ouverte.
 */
export function isCardPaymentOpen(): boolean {
  if (process.env.VERCEL_ENV !== 'production') return true;
  // Liste blanche: seule une cle LIVE ouvre la carte (une cle absente ou
  // inconnue ferme, plutot que de laisser passer).
  return /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? '');
}

export const CARD_PAYMENT_UNAVAILABLE = 'CARD_PAYMENT_UNAVAILABLE';

/** Refus des routes de paiement quand la carte est fermee, sinon `null`. */
export function refuseIfCardPaymentClosed(): NextResponse | null {
  if (isCardPaymentOpen()) return null;
  return NextResponse.json(
    {
      error:
        "Le paiement par carte n'est pas encore ouvert. Nous vous contacterons pour le paiement.",
      code: CARD_PAYMENT_UNAVAILABLE,
    },
    { status: 503 },
  );
}
