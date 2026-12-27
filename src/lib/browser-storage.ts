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
  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
      memory.delete(key);
    } catch {
      memory.set(key, value);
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
