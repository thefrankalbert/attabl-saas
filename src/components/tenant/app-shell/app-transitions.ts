import type { NavDirection } from '@/lib/nav-direction';
import type { Platform } from '@/lib/platform';

/** Nom de la transition du conteneur qui defile (voir storefront-transitions.css). */
export const PAGE_TRANSITION_NAME = 'app-page';
const OLD = `::view-transition-old(${PAGE_TRANSITION_NAME})`;
const NEW = `::view-transition-new(${PAGE_TRANSITION_NAME})`;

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

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Joue l'animation d'ecran sur les images de la transition en cours (ancienne et
 * nouvelle). Rend la fonction qui l'arrete, ou rien quand il n'y a rien a jouer.
 */
export function playPageTransition(
  platform: Platform,
  dir: NavDirection,
): (() => void) | undefined {
  if (reduceMotion()) return undefined;
  const f = frames(platform, dir);
  if (!f) return undefined;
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
}

/**
 * Au-dela, on libere l'ecran meme si la page precedente n'est pas revenue.
 * Chromium rend le retour en ~20 ms ; Safari retarde le popstate pendant la
 * transition et ne le traite qu'une fois l'ecran libere (mesure au simulateur):
 * une attente courte borne le gel de l'ecran.
 */
const BACK_TIMEOUT_MS = 350;

let animatedBackRunning = false;

/** Vrai pendant un retour lance par animatedHistoryBack (son popstate n'appelle pas le fondu). */
export function isAnimatedBackRunning(): boolean {
  return animatedBackRunning;
}

/**
 * Retour par l'historique AVEC glissement. React n'anime jamais une transition
 * lancee pendant un popstate (il laisse le navigateur gerer son geste natif):
 * pour les boutons retour de l'app, la transition est donc demarree ici, autour
 * du retour, et se termine quand la page precedente est rendue.
 */
export function animatedHistoryBack(platform: Platform, go: () => void): void {
  const main = document.getElementById('main-content');
  if (!main || typeof document.startViewTransition !== 'function' || reduceMotion()) {
    go();
    return;
  }
  const from = window.location.pathname;
  animatedBackRunning = true;
  main.style.viewTransitionName = PAGE_TRANSITION_NAME;
  const vt = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        go();
        const t0 = performance.now();
        // Pas de requestAnimationFrame ici: le navigateur suspend le rendu (et
        // donc les rAF) pendant la mise a jour d'une transition.
        const check = () => {
          if (window.location.pathname !== from || performance.now() - t0 > BACK_TIMEOUT_MS) {
            setTimeout(resolve, 0);
          } else setTimeout(check, 16);
        };
        check();
      }),
  );
  let stop: (() => void) | undefined;
  vt.ready.then(
    () => {
      stop = playPageTransition(platform, 'back');
    },
    () => undefined,
  );
  vt.finished.finally(() => {
    stop?.();
    animatedBackRunning = false;
    main.style.viewTransitionName = '';
  });
}

/**
 * Retour systeme (bouton Android, geste du navigateur) vers un autre ecran:
 * React a deja rendu la page sans transition. Simple fondu d'entree, en opacite
 * seulement: une translation ferait sauter les elements `fixed` de la page.
 */
export function fadeInAfterSystemBack(): void {
  if (reduceMotion()) return;
  document
    .getElementById('main-content')
    ?.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}
