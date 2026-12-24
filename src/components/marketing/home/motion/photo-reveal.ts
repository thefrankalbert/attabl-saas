import { MOTION_QUERY } from './motion-math';

// Depart doux, longue arrivee (regle du studio : jamais de mouvement lineaire).
const EASE = 'cubic-bezier(0.33, 0, 0.2, 1)';
const FRAME_MS = 1000;
const ZOOM_MS = 1400;
const HIDDEN_CLIP = 'inset(25% round 20px)';

/**
 * Devoilement des photos ([data-revele]), comme sur squareup.com : il part une
 * fois, quand la photo entre a l'ecran, et se joue dans le temps. Lie au
 * defilement (version precedente), un cran de molette faisait la moitie de
 * l'effet d'un coup : mouvement saccade, juge "trop agressif".
 * Web Animations plutot qu'une transition CSS : les panneaux "Pour qui" ont deja
 * leur propre transition, qu'une regle CSS ecraserait.
 */
export function startPhotoReveal(root: HTMLElement): () => void {
  const media = window.matchMedia(MOTION_QUERY);
  const photos = [...root.querySelectorAll<HTMLElement>('[data-revele]')];
  const running: Animation[] = [];
  let observer: IntersectionObserver | null = null;

  const setHidden = (el: HTMLElement, hidden: boolean): void => {
    el.style.clipPath = hidden ? HIDDEN_CLIP : '';
    el.style.opacity = hidden ? '0' : '';
    const image = el.querySelector('img');
    if (image) image.style.transform = hidden ? 'scale(1.2)' : '';
  };

  // fill backwards : l'animation peut demarrer une image apres l'effacement du style
  // cache ; sans lui, la photo s'affichait entiere pendant cette image (eclair).
  const open = (el: HTMLElement): void => {
    setHidden(el, false);
    running.push(
      el.animate(
        [
          { clipPath: HIDDEN_CLIP, opacity: 0 },
          { opacity: 1, offset: 0.45 },
          { clipPath: 'inset(0% round 0px)', opacity: 1 },
        ],
        { duration: FRAME_MS, easing: EASE, fill: 'backwards' },
      ),
    );
    const image = el.querySelector('img');
    if (image) {
      running.push(
        image.animate([{ transform: 'scale(1.2)' }, { transform: 'scale(1)' }], {
          duration: ZOOM_MS,
          easing: EASE,
          fill: 'backwards',
        }),
      );
    }
  };

  const start = (): void => {
    // Premier releve de chaque photo : deja a l'ecran (retour arriere, ancre,
    // changement de langue), elle reste affichee sans rejouer ; sinon elle se cache
    // et attend son entree.
    const pending = new Set(photos);
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const first = pending.delete(el);
          // Dans le dixieme du bas : hors zone, mais deja peinte. La cacher ferait un eclair.
          const { top, bottom } = entry.boundingClientRect;
          const painted = top < window.innerHeight && bottom > 0;
          if (!entry.isIntersecting && !(first && painted)) {
            if (first) setHidden(el, true);
            continue;
          }
          observer?.unobserve(el);
          if (!first) open(el);
        }
      },
      // Part quand la photo depasse le bas de l'ecran d'un dixieme environ.
      { rootMargin: '0px 0px -10% 0px' },
    );
    for (const el of photos) observer.observe(el);
  };

  const stop = (): void => {
    observer?.disconnect();
    observer = null;
    for (const animation of running.splice(0)) animation.cancel();
    for (const el of photos) setHidden(el, false);
  };

  const onQueryChange = (): void => {
    stop();
    if (media.matches) start();
  };

  if (media.matches) start();
  media.addEventListener('change', onQueryChange);
  return () => {
    media.removeEventListener('change', onQueryChange);
    stop();
  };
}
