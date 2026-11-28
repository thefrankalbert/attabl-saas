/**
 * Onglets a recharger quand un NOUVEAU service worker prend la main (lot 2 des
 * roles, constat N8) : seulement l'ecran cuisine. C'est le seul ecran qu'on
 * laisse ouvert des jours sans y toucher, et l'ancien lit encore la table
 * `orders`, que la fermeture des lectures d'argent lui retire.
 *
 * Les deux formes d'adresse existent : `/admin/kitchen` sur le sous-domaine du
 * restaurant, `/sites/<slug>/admin/kitchen` sur le domaine principal.
 */
export function isKitchenScreenUrl(url: string): boolean {
  try {
    return /\/admin\/kitchen\/?$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
