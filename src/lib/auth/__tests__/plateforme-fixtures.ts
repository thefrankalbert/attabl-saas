/**
 * Fabriques des tests de session de plateforme (`verifierSessionPlateforme`):
 * revendications d'un jeton et faux appel `facteurs_plateforme_conformes`.
 */

/** Revendications aal2 dont le dernier code TOTP date de `ageSeconds`. */
export function claimsAal2(ageSeconds = 5, nowSeconds = Date.now() / 1000) {
  return {
    aal: 'aal2' as const,
    amr: [
      { method: 'totp', timestamp: Math.floor(nowSeconds - ageSeconds) },
      // Ancien mot de passe: ne doit JAMAIS compter pour la fenetre.
      { method: 'password', timestamp: Math.floor(nowSeconds - 40 * 3600) },
    ],
  };
}

/** Faux `rpc` de la fonction SQL (facteurs conformes ou non, ou erreur). */
export function rpcConformes(reponse: boolean | 'erreur' = true) {
  return async () =>
    reponse === 'erreur'
      ? { data: null, error: { message: 'boom' } }
      : { data: reponse, error: null };
}
