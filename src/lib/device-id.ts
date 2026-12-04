/**
 * Identifiant d'appareil du convive (audit 2026-12-03, D8) : un UUID tire une
 * fois et garde dans le navigateur. Il sert de cle aux limites de debit de la
 * commande et du code promo, a la place de l'adresse IP que toute une salle
 * partage sur le Wi-Fi du restaurant. Ce n'est PAS une preuve : un script peut
 * en changer, d'ou les filets par IP cote serveur. Sans stockage (navigation
 * privee stricte), rien n'est envoye et le serveur retombe sur l'IP.
 */
const DEVICE_KEY = 'attabl_device_id';

export function getDeviceId(): string | undefined {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return undefined;
  }
}
