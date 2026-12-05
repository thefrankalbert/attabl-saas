'use client';

import { ViewTransition, type ReactNode } from 'react';
import { navDirection, type NavDirection } from '@/lib/nav-direction';
import type { Platform } from '@/lib/platform';
import { useAppShell } from './app-shell-context';

/** Nom de la transition du conteneur qui defile (voir storefront-transitions.css). */
const NAME = 'app-page';
const OLD = `::view-transition-old(${NAME})`;
const NEW = `::view-transition-new(${NAME})`;

type Frames = [Keyframe[], Keyframe[]];

/**
 * iOS: l'ecran pousse arrive de la droite et recouvre l'ancien, qui recule d'un
 * tiers en s'assombrissant (UINavigationController). Retour: l'inverse.
 * Android et ordinateur: axe horizontal Material 3 (30 px + fondu).
 * Onglets: fondu court, sans direction.
 */
function frames(platform: Platform, dir: NavDirection): Frames | null {
  if (dir === 'tab') {
    return [
      [{ opacity: 1 }, { opacity: 0 }],
      [{ opacity: 0 }, { opacity: 1 }],
    ];
  }
  if (dir !== 'forward' && dir !== 'back') return null;
  const fwd = dir === 'forward';
  if (platform === 'ios') {
    return fwd
      ? [
          [
            { transform: 'translateX(0)', filter: 'brightness(1)' },
            { transform: 'translateX(-30%)', filter: 'brightness(0.92)' },
          ],
          [{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }],
        ]
      : [
          [{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }],
          [
            { transform: 'translateX(-30%)', filter: 'brightness(0.92)' },
            { transform: 'translateX(0)', filter: 'brightness(1)' },
          ],
        ];
  }
  const out = fwd ? '-30px' : '30px';
  return [
    [
      { transform: 'translateX(0)', opacity: 1 },
      { transform: `translateX(${out})`, opacity: 0, offset: 0.35 },
      { transform: `translateX(${out})`, opacity: 0 },
    ],
    [
      { transform: `translateX(${fwd ? '30px' : '-30px'})`, opacity: 0 },
      { transform: `translateX(${fwd ? '30px' : '-30px'})`, opacity: 0, offset: 0.3 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
  ];
}

/**
 * `main#main-content`, seul conteneur qui defile, enveloppe dans un
 * `<ViewTransition>`: chaque navigation (une transition React dans Next) le
 * photographie avant/apres, et l'animation est choisie ici selon la plateforme
 * et le sens depose par le geste (lien, bouton retour, retour systeme). Les
 * mises a jour sans geste (Suspense, rafraichissement) restent instantanees:
 * le CSS coupe l'animation par defaut du navigateur.
 */
export function AppMain({ children }: { children: ReactNode }) {
  const { platform } = useAppShell();

  const onUpdate = () => {
    const dir = navDirection.consume();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const f = frames(platform, dir);
    if (!f) return;
    const root = document.documentElement;
    const ios = platform === 'ios' && dir !== 'tab';
    const timing: KeyframeAnimationOptions = {
      duration: dir === 'tab' ? 150 : ios ? 380 : 300,
      easing: ios ? 'cubic-bezier(0.32, 0.72, 0, 1)' : 'cubic-bezier(0.2, 0, 0, 1)',
      fill: 'both',
    };
    // Retour iOS: l'ecran qui part reste au-dessus de celui qui revient.
    if (ios && dir === 'back') root.dataset.appVt = 'back';
    const a = root.animate(f[0], { ...timing, pseudoElement: OLD });
    const b = root.animate(f[1], { ...timing, pseudoElement: NEW });
    return () => {
      a.cancel();
      b.cancel();
      delete root.dataset.appVt;
    };
  };

  return (
    <ViewTransition name={NAME} update={NAME} onUpdate={onUpdate}>
      <main
        id="main-content"
        className="relative flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
      >
        {children}
      </main>
    </ViewTransition>
  );
}
