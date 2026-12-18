/**
 * Refus `weak_password` de GoTrue (422): `reasons` peut contenir `pwned` quand
 * le mot de passe figure dans une fuite connue (HIBP, actif depuis le 2026-12-18).
 * Rend `null` pour toute autre erreur, `{ pwned }` pour ce refus.
 */
export function weakPasswordRefusal(
  error: { code?: string; reasons?: unknown } | null | undefined,
): { pwned: boolean } | null {
  if (error?.code !== 'weak_password') return null;
  return { pwned: Array.isArray(error.reasons) && error.reasons.includes('pwned') };
}
