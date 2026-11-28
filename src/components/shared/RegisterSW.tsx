'use client';

import { useEffect } from 'react';
import { logger } from '@/lib/logger';

// Registers the Serwist service worker (public/sw.js) on every page load so the
// app shell is precached and survives a reload while offline. Production only:
// `serwist build` only emits public/sw.js in the production build, and running a
// SW under `next dev` (HMR) causes stale-asset headaches.
const SW_ENABLED = process.env.NODE_ENV === 'production';

// Lot 2 des roles (V4). Un navigateur ne cherche une nouvelle version du worker
// qu'a une navigation : un ecran laisse ouvert des jours ne la voyait jamais.
// La page la demande donc elle-meme, toutes les heures.
const SW_UPDATE_INTERVAL_MS = 60 * 60 * 1000;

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
          // Hors ligne ou serveur injoignable : sans importance, on reessaie.
          registration.update().catch(() => undefined);
        }, SW_UPDATE_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) {
          logger.warn('Service worker registration failed', {
            error: err instanceof Error ? err.message : String(err),
          });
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
