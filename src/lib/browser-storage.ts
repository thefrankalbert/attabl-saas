/**
 * localStorage qui ne leve jamais. Certains navigateurs refusent le stockage
 * (cookies bloques, fenetre isolee ouverte par un lecteur de QR) ou il est plein.
 * La valeur vit alors en memoire, le temps de la page : le menu et la commande
 * marchent, mais tout est oublie au rechargement.
 */
const memory = new Map<string, string>();

export const browserStorage = {
  getItem(key: string): string | null {
    // Une ecriture refusee est plus recente que ce que le navigateur a garde.
    const kept = memory.get(key);
    if (kept !== undefined) return kept;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /**
   * true : ecrit dans le navigateur. false : garde en memoire seulement.
   * Ecriture refusee : le navigateur garde l'ancienne valeur, sauf avec 'drop',
   * pour une cle ou mieux vaut tout perdre que la voir revenir (table du QR).
   */
  setItem(key: string, value: string, onRefused: 'keep' | 'drop' = 'keep'): boolean {
    try {
      window.localStorage.setItem(key, value);
      memory.delete(key);
      return true;
    } catch {
      memory.set(key, value);
      if (onRefused === 'drop') {
        try {
          // Un retrait marche meme quand le stockage est plein.
          window.localStorage.removeItem(key);
        } catch {
          // Stockage refuse : il n'y a rien a effacer.
        }
      }
      return false;
    }
  },
  removeItem(key: string): void {
    memory.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Stockage refuse : il n'y a rien a effacer.
    }
  },
};
