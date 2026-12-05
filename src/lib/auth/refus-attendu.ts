/**
 * Refus normal d'un formulaire d'authentification: mot de passe faux, trop de
 * tentatives, champ invalide, nom de restaurant deja pris. Ce n'est pas une panne,
 * l'ecran explique deja la cause a la personne. Il ne doit donc pas partir dans
 * Sentry comme une erreur (alerte pour rien le jour du lancement).
 *
 * Seules les reponses 4xx du serveur sont des refus attendus. Un 5xx, un reseau
 * coupe ou une reponse illisible restent de vraies erreurs.
 */
export class RefusAttendu extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'RefusAttendu';
    this.status = status;
  }
}

/** Rend un refus attendu pour un 4xx, une erreur ordinaire sinon. */
export function erreurDeReponse(message: string, status: number): Error {
  return status >= 400 && status < 500 ? new RefusAttendu(message, status) : new Error(message);
}
