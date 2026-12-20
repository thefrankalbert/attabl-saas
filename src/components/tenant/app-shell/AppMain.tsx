'use client';

import { ViewTransition, type ReactNode } from 'react';
import { navDirection } from '@/lib/nav-direction';
import { useAppShell } from './app-shell-context';
import { PAGE_TRANSITION_NAME, playPageTransition } from './app-transitions';

/**
 * `main#main-content`, seul conteneur qui defile, enveloppe dans un
 * `<ViewTransition>`: chaque navigation (une transition React dans Next) le
 * photographie avant/apres, et l'animation est choisie ici selon la plateforme
 * et le sens depose par le geste (lien, bouton retour, retour systeme). Les
 * mises a jour sans geste (Suspense, rafraichissement) restent instantanees:
 * le CSS coupe l'animation par defaut du navigateur. Le fond blanc est
 * necessaire: sans lui, l'image du nouvel ecran est transparente et l'ancien
 * transparait au lieu d'etre recouvert (mesure dans Safari et Chromium).
 */
export function AppMain({ children }: { children: ReactNode }) {
  const { platform } = useAppShell();

  const onUpdate = () => playPageTransition(platform, navDirection.consume());

  return (
    <ViewTransition name={PAGE_TRANSITION_NAME} update={PAGE_TRANSITION_NAME} onUpdate={onUpdate}>
      <main
        id="main-content"
        className="relative mx-auto w-full max-w-3xl flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-white has-[[data-full-bleed]]:max-w-none"
      >
        {children}
      </main>
    </ViewTransition>
  );
}
