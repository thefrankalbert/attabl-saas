/**
 * Le paiement de l'abonnement par Orange Money est-il ouvert pour ce
 * restaurant ? Oui si ATTABL a configure son numero
 * (ORANGE_MONEY_SUBSCRIPTION_NUMBER) et que le restaurant facture en FCFA
 * d'Afrique de l'Ouest (XOF) : le numero ATTABL est un numero Orange Money
 * Burkina, un transfert depuis la zone XAF (Cameroun) n'y arrive pas tel quel.
 * Sinon, la caisse par carte (Stripe) reste en place.
 */
export function orangeMoneyNumberFor(currency: string | null | undefined): string | null {
  const number = process.env.ORANGE_MONEY_SUBSCRIPTION_NUMBER?.trim();
  return number && currency === 'XOF' ? number : null;
}

export function orangeMoneyOpenFor(currency: string | null | undefined): boolean {
  return orangeMoneyNumberFor(currency) !== null;
}
