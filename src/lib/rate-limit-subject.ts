/**
 * Cle "appareil" des limites de debit publiques (audit 2026-12-03, D8) :
 * l'identifiant d'appareil envoye par le navigateur, l'IP a defaut. Toute une
 * salle sort par la meme IP de Wi-Fi ; le filet par IP (`orderIpLimiter`) reste
 * applique en plus, car un script peut changer d'identifiant.
 */
export function rateLimitSubject(deviceId: string | undefined, ip: string): string {
  return deviceId ? `dev:${deviceId}` : `ip:${ip}`;
}
