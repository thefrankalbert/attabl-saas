'use client';

import { useEffect, useState } from 'react';
import { useUpdateAvailable } from '@/hooks/useUpdateAvailable';
import { getOrderOutbox } from '@/lib/offline/outbox-idb';
import { getOutboxIdentity } from '@/lib/offline/outbox-identity';
import { KDS_UPDATE_MESSAGE } from '@/lib/offline/sw-kitchen-reload';

const RETRY_MS = 5_000;
/** Jamais deux rechargements automatiques rapproches (deploiement en cours). */
const MIN_GAP_MS = 5 * 60 * 1000;
const STORAGE_KEY = 'kds-auto-reload-at';
/** Marque "le son est deverrouille sur ce document" (voir KitchenClient). */
export const KDS_SOUND_UNLOCKED_KEY = 'kds-sound-unlocked';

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
 *
 * Deux sources disent "nouvelle version" : la page elle-meme (`/api/version`)
 * et le service worker qui vient de prendre la main (message
 * `KDS_UPDATE_READY`). Les deux passent par ces MEMES gardes : le worker ne
 * recharge jamais lui-meme un ecran qui lui repond.
 *
 * Avant de recharger, la marque "son deverrouille" est effacee : le navigateur
 * ne joue un son qu'apres un geste sur le document COURANT. Sans cela, l'ecran
 * recharge seul restait muet sans rien demander, et la premiere commande du
 * soir arrivait sans sonnerie.
 */
export function useKitchenAutoReload(currentVersion: string | undefined, isBusy: () => boolean) {
  const versionChanged = useUpdateAvailable(currentVersion);
  const [workerUpdated, setWorkerUpdated] = useState(false);
  const updateAvailable = versionChanged || workerUpdated;

  useEffect(() => {
    const worker = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== KDS_UPDATE_MESSAGE) return;
      // La reponse dit au worker de ne PAS recharger lui-meme cet onglet.
      event.ports[0]?.postMessage('ack');
      setWorkerUpdated(true);
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, []);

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
        sessionStorage.removeItem(KDS_SOUND_UNLOCKED_KEY);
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
