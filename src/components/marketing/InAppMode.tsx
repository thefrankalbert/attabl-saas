'use client';

import { useInApp } from '@/lib/in-app';

/**
 * Mode app (voir lib/in-app.ts): pose data-in-app sur <html>, et la regle ci-dessous
 * masque tous les liens vers les tarifs et l'inscription (et leur <li> parent).
 * Limite connue: les pages marketing sont statiques (ISR) et la CSP exige un nonce
 * pour tout script inline, donc le masquage s'applique a l'hydratation, pas au
 * premier rendu.
 */
const HIDE_RULES = ['/pricing', '/signup']
  .flatMap((p) => [
    `html[data-in-app] a[href^="${p}"]`,
    `html[data-in-app] li:has(> a[href^="${p}"])`,
  ])
  .join(',');

export function InAppMode() {
  useInApp();
  return <style>{`${HIDE_RULES}{display:none!important}`}</style>;
}
