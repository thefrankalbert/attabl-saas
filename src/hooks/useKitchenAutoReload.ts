'use client';

import { useEffect } from 'react';
import { useUpdateAvailable } from '@/hooks/useUpdateAvailable';
import { getOrderOutbox } from '@/lib/offline/outbox-idb';
import { getOutboxIdentity } from '@/lib/offline/outbox-identity';

const RETRY_MS = 5_000;
/** Jamais deux rechargements automatiques rapproches (deploiement en cours). */
const MIN_GAP_MS = 5 * 60 * 1000;
const STORAGE_KEY = 'kds-auto-reload-at';

/**
 * L'ecran cuisine se recharge SEUL quand une nouvelle version est servie
 * (lot 2 des roles, constat H2) : une tablette de cuisine reste ouverte des
 * jours, personne n'y clique sur un bandeau.
 *
 * Il attend pour cela trois conditions, reverifiees toutes les 5 secondes :
 *   - aucun geste n'attend sa reponse (`isBusy`) ;
 *   - la file hors ligne est vide (un geste en attente n'est jamais perdu par
 *     un rechargement, mais on ne recharge pas par-dessus) ;
 *   - le reseau est la (hors ligne, recharger afficherait la page de secours).
 */
export function useKitchenAutoReload(currentVersion: string | undefined, isBusy: () => boolean) {
  const updateAvailable = useUpdateAvailable(currentVersion);

  useEffect(() => {
    if (!updateAvailable) return;
    let cancelled = false;

    const attempt = async () => {
      if (cancelled || isBusy() || navigator.onLine === false) return;
      const outbox = getOrderOutbox();
      const queued = outbox ? await outbox.countDrainable(getOutboxIdentity() ?? undefined) : 0;
      if (cancelled || queued > 0 || isBusy()) return;
      try {
        const last = Number(sessionStorage.getItem(STORAGE_KEY)) || 0;
        if (Date.now() - last < MIN_GAP_MS) return;
        sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
      } catch {
        // sessionStorage indisponible : on recharge quand meme.
      }
      window.location.reload();
    };

    void attempt();
    const interval = setInterval(() => void attempt(), RETRY_MS);
    const onOnline = () => void attempt();
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('online', onOnline);
    };
  }, [updateAvailable, isBusy]);
}
