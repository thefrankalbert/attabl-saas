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

/** Message du service worker a l'ecran cuisine : "une nouvelle version est la". */
export const KDS_UPDATE_MESSAGE = 'KDS_UPDATE_READY';

/**
 * Le worker ne recharge pas lui-meme un ecran cuisine du NOUVEAU code : il le
 * lui demande, et l'ecran decide (useKitchenAutoReload : aucun geste en cours,
 * file hors ligne vide, pas deux rechargements en cinq minutes). Une seule
 * regle de rechargement au lieu de deux.
 *
 * Rend `true` si la page a repondu. Un ecran de l'ANCIEN code n'ecoute pas ce
 * message : sans reponse dans le delai, le worker le recharge lui-meme (c'est
 * le seul moyen de l'amener sur le nouveau code).
 */
export function askPageToReload(
  client: { postMessage(message: unknown, transfer: Transferable[]): void },
  timeoutMs = 2_000,
): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      channel.port1.close();
      resolve(false);
    }, timeoutMs);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(true);
    };
    client.postMessage({ type: KDS_UPDATE_MESSAGE }, [channel.port2]);
  });
}
