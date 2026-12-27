'use client';

import { useEffect } from 'react';
import { logger } from '@/lib/logger';
import { isKitchenScreenUrl } from '@/lib/offline/sw-kitchen-reload';

// Registers the Serwist service worker (public/sw.js) on every page load so the
// app shell is precached and survives a reload while offline. Production only:
// `serwist build` only emits public/sw.js in the production build, and running a
// SW under `next dev` (HMR) causes stale-asset headaches.
const SW_ENABLED = process.env.NODE_ENV === 'production';

// Lot 2 des roles (V4). Un navigateur ne cherche une nouvelle version du worker
// qu'a une navigation : un ecran laisse ouvert des jours ne la voyait jamais.
// L'ECRAN CUISINE la demande donc lui-meme, toutes les heures. Lui seul : un
// nouveau worker purge les fichiers precaches de l'ancienne version, et une
// caisse ouverte qui charge plus tard un morceau de son ancienne version (un
// dialogue) le trouverait absent. Les autres ecrans gardent la regle d'avant :
// le worker se met a jour a leur prochaine navigation.
const SW_UPDATE_INTERVAL_MS = 60 * 60 * 1000;

// Echecs qui ne sont pas des pannes du site (releve Sentry ATTABL-SAAS-3W) :
// robots Google ("Rejected"), coupure reseau sous Chrome puis sous Safari.
// shortcut: Safari dit aussi "load failed" pour un sw.js en 404 ou 500 ; Chrome,
// lui, donne le code et avertit encore.
const HARMLESS_FAILURES = [
  /^Rejected$/,
  /(^|: )An unknown error occurred when fetching the script\.?$/,
  /^Script \S+\/sw\.js load failed$/,
];

function isHarmless(name: string | undefined, message: string): boolean {
  // SecurityError : refus du navigateur (navigation privee, navigateur integre),
  // sauf quand il signale un sw.js mal servi (HTML, redirection) ou bloque par notre CSP.
  if (name === 'SecurityError' && !/mime type|redirect|content security policy/i.test(message))
    return true;
  return HARMLESS_FAILURES.some((pattern) => pattern.test(message));
}

export function RegisterSW() {
  useEffect(() => {
    if (!SW_ENABLED || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    let cancelled = false;
    let updateTimer: ReturnType<typeof setInterval> | undefined;
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js');
        if (cancelled) return;
        updateTimer = setInterval(() => {
          if (!isKitchenScreenUrl(window.location.href)) return;
          // Hors ligne ou serveur injoignable : sans importance, on reessaie.
          registration.update().catch(() => undefined);
        }, SW_UPDATE_INTERVAL_MS);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        if (!cancelled && !isHarmless((err as Error | undefined)?.name, error)) {
          logger.warn('Service worker registration failed', { error });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (updateTimer) clearInterval(updateTimer);
    };
  }, []);

  return null;
}
