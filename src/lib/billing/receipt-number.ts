/** 32 signes sans 0, O, 1 ni I : le numero se dicte au telephone sans erreur. */
const SIGNS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Numero de recu propose, au format accepte par `manualActivationSchema`. */
export function proposeReceiptNumber(now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10).replaceAll('-', '');
  // 256 est un multiple de 32 : le reste ne favorise aucun signe.
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => SIGNS[b % 32]);
  return `ATTABL-${day}-${suffix.join('')}`;
}
