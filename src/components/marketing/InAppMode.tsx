'use client';

import { useInApp } from '@/lib/in-app';

/**
 * Mode app (voir lib/in-app.ts): pose data-in-app sur <html>, et la regle ci-dessous
 * masque tous les liens vers les tarifs et l'inscription (et leur <li> parent).
 * Limite connue: les pages marketing sont statiques (ISR) et la CSP exige un nonce
 * pour tout script inline, donc le masquage s'applique a l'hydratation, pas au
 * premier rendu.
 */
const PATHS = ['/pricing', '/signup'];
// Deux regles separees: un navigateur sans :has ignore la seconde, la premiere reste valide.
const HIDE_LINKS = PATHS.map((p) => `html[data-in-app] a[href^="${p}"]`).join(',');
const HIDE_ITEMS = PATHS.map((p) => `html[data-in-app] li:has(> a[href^="${p}"])`).join(',');

export function InAppMode() {
  useInApp();
  return (
    <style>{`${HIDE_LINKS}{display:none!important}${HIDE_ITEMS}{display:none!important}`}</style>
  );
}
