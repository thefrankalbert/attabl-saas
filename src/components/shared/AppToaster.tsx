'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { toast, useSonner } from 'sonner';
import { Toaster } from '@/components/ui/sonner';

/** Sous les en-tetes et leur champ de recherche : retour, panier et recherche restent visibles. */
const BELOW_HEADERS = 'calc(env(safe-area-inset-top, 0px) + 112px)';
/** Caisse : le vide au milieu de sa barre du haut, pour ne pas couvrir les categories. */
const IN_POS_BAR = 'calc(env(safe-area-inset-top, 0px) + 4px)';
/** Largeur sous laquelle sonner applique `mobileOffset`. */
const PHONE = '(max-width: 600px)';

/**
 * Le Toaster de l'application, en haut au centre (en bas a droite, la
 * notification couvrait le bouton Encaisser de la caisse). La caisse est reglee
 * ici, sans toucher a ses fichiers.
 */
export function AppToaster() {
  const isPos = usePathname()?.endsWith('/admin/pos') ?? false;
  const { toasts } = useSonner();
  const timed = useRef(new Set<number | string>());

  // Au telephone la notification reste sur les categories : une simple
  // confirmation de caisse part apres 2 s. Erreurs et boutons gardent leur duree.
  useEffect(() => {
    if (!isPos || !window.matchMedia(PHONE).matches) return;
    for (const t of toasts) {
      if (t.type !== 'success' || t.action || timed.current.has(t.id)) continue;
      timed.current.add(t.id);
      // Sans nettoyage : un autre message ne doit pas annuler ce delai.
      setTimeout(() => {
        timed.current.delete(t.id);
        toast.dismiss(t.id);
      }, 2000);
    }
  }, [isPos, toasts]);

  return (
    <Toaster
      position="top-center"
      style={{ '--width': '20rem' } as React.CSSProperties}
      offset={{ top: isPos ? IN_POS_BAR : BELOW_HEADERS }}
      mobileOffset={{ top: BELOW_HEADERS }}
    />
  );
}
