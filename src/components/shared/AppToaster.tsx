'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { toast, useSonner } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { createMediaStore } from '@/contexts/DeviceContext';
import { MEDIA_QUERIES } from '@/lib/layout/breakpoints';

/** Sous les en-tetes et leur champ de recherche : retour, panier et recherche restent visibles. */
const BELOW_HEADERS = 'calc(env(safe-area-inset-top, 0px) + 112px)';
/** Caisse : le vide au milieu de sa barre du haut, pour ne pas couvrir les categories. */
const IN_POS_BAR = 'calc(env(safe-area-inset-top, 0px) + 4px)';
/** Seuil de la caisse (onglets Articles / Panier), et non celui de sonner (600px). */
const phoneStore = createMediaStore(MEDIA_QUERIES.mobile);

/**
 * Le Toaster de l'application, en haut au centre (en bas a droite, la
 * notification couvrait le bouton Encaisser de la caisse). La caisse est reglee
 * ici, sans toucher a ses fichiers.
 */
export function AppToaster() {
  const isPos = usePathname()?.endsWith('/admin/pos') ?? false;
  const { toasts } = useSonner();
  const timed = useRef(new Set<number | string>());
  const isPhone = useSyncExternalStore(
    phoneStore.subscribe,
    phoneStore.getSnapshot,
    phoneStore.getServerSnapshot,
  );

  // Au telephone la notification reste sur les categories : une simple
  // confirmation de caisse part apres 2 s. Erreurs et boutons gardent leur duree.
  useEffect(() => {
    if (!isPos || !isPhone) return;
    for (const t of toasts) {
      if (t.type !== 'success' || t.action || timed.current.has(t.id)) continue;
      timed.current.add(t.id);
      // Sans nettoyage : un autre message ne doit pas annuler ce delai.
      setTimeout(() => {
        timed.current.delete(t.id);
        toast.dismiss(t.id);
      }, 2000);
    }
  }, [isPos, isPhone, toasts]);

  return (
    <Toaster
      position="top-center"
      style={{ '--width': '20rem' } as React.CSSProperties}
      offset={{ top: isPos && !isPhone ? IN_POS_BAR : BELOW_HEADERS }}
      mobileOffset={{ top: BELOW_HEADERS }}
    />
  );
}
