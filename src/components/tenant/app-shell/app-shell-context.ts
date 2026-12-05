'use client';

import { createContext, useContext, useEffect, useId, useRef } from 'react';
import type { LayerStack } from '@/lib/layer-stack';
import type { Platform } from '@/lib/platform';

// Contexte et hooks de la coque, dans un .ts (sans JSX): les composants partages
// (InstallPrompt, useRipple) les lisent sans importer le composant de coque, qui
// vit hors de la zone de la feuille de style publique (voir zones-css.test.ts).

export interface AppShellValue {
  platform: Platform;
  /** Application installee. Pour la logique seulement: le visuel passe par le CSS `display-mode`. */
  standalone: boolean;
  stack: LayerStack | null;
  /** Ferme la couche puis navigue. `false` = pas de coque: l'appelant navigue lui-meme. */
  closeAndNavigate: (layerId: string, href: string) => boolean;
  /** Retour en arriere dans l'app, ou repli quand l'app s'est ouverte sur cet ecran. */
  goBack: (fallbackHref: string) => void;
}

const NO_SHELL: AppShellValue = {
  platform: 'other',
  standalone: false,
  stack: null,
  closeAndNavigate: () => false,
  goBack: () => window.history.back(),
};

export const AppShellContext = createContext<AppShellValue>(NO_SHELL);

export function useAppShell(): AppShellValue {
  return useContext(AppShellContext);
}

/**
 * Enregistre une couche (feuille, recherche, modal) dans le registre de la coque:
 * le retour systeme la ferme au lieu de quitter la page. `pushOnOpen: false` pour
 * une couche ouverte sans geste de l'utilisateur (Chrome saute ces entrees).
 * Retourne l'identifiant a passer a `closeAndNavigate`.
 */
export function useLayer(
  open: boolean,
  onClose: () => void,
  { pushOnOpen = true }: { pushOnOpen?: boolean } = {},
): string {
  const { stack } = useAppShell();
  const id = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open || !stack) return;
    const hrefAtOpen = window.location.pathname + window.location.search;
    stack.open(id, () => onCloseRef.current(), pushOnOpen);
    return () => {
      // Demontee par une navigation: garder l'entree d'historique sans jamais
      // appeler back() (il annulerait la navigation en cours). Sinon c'est une
      // fermeture par l'interface: on retire l'entree.
      const hrefNow = window.location.pathname + window.location.search;
      if (hrefNow === hrefAtOpen) stack.release(id);
      else stack.abandon(id);
    };
  }, [open, stack, id, pushOnOpen]);

  return id;
}
