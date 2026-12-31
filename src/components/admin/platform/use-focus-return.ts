'use client';

import { useRef } from 'react';

/**
 * Rend le focus a l'element qui a ouvert la fenetre. Les fenetres de la console
 * s'ouvrent par un etat, sans `DialogTrigger` : Radix ne sait pas a qui le rendre
 * et le clavier repartait du haut de la page. A poser sur `DialogContent`.
 */
export function useFocusReturn() {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    },
  };
}
