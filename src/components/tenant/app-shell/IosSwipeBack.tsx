'use client';

import { useEffect, type RefObject } from 'react';
import { usePathname } from 'next/navigation';
import { useAppShell } from './app-shell-context';

const EDGE_PX = 24;
const LOCK_PX = 10;
const DISTANCE_RATIO = 0.35;
const VELOCITY_PX_MS = 0.5;
const SLIDE_MS = 200;

/** Defilement horizontal en cours ou zone qui refuse le geste (carrousels). */
function blocksSwipe(target: EventTarget | null, container: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== container) {
    if (el.dataset.swipeBack === 'off') return true;
    if (el.scrollWidth > el.clientWidth && el.scrollLeft > 0) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Geste "retour par le bord gauche" d'une app iOS installee (Safari a deja le
 * sien dans un onglet). Le CONTENEUR de la coque suit le doigt: il a la taille
 * de l'ecran, donc les elements `fixed` restent alignes. Actif seulement si
 * aucune couche n'est ouverte et si le retour reste dans l'app.
 */
export function IosSwipeBack({
  containerRef,
  canGoBack,
}: {
  containerRef: RefObject<HTMLElement | null>;
  canGoBack: () => boolean;
}) {
  const { platform, standalone, stack } = useAppShell();
  const pathname = usePathname();

  // Nouvel ecran affiche: le conteneur revient en place.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = '';
  }, [pathname, containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || platform !== 'ios' || !standalone) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let tracking = false;
    let locked = false;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let dx = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const blockScroll = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    const stop = () => {
      tracking = false;
      if (locked) el.removeEventListener('touchmove', blockScroll);
      locked = false;
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE_PX) return;
      if ((stack?.openCount() ?? 0) > 0 || !canGoBack()) return;
      if (blocksSwipe(e.target, el)) return;
      tracking = true;
      startX = t.clientX;
      startY = t.clientY;
      startTime = e.timeStamp;
      dx = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const t = e.touches[0];
      const mx = t.clientX - startX;
      const my = t.clientY - startY;
      if (!locked) {
        if (Math.abs(mx) < LOCK_PX && Math.abs(my) < LOCK_PX) return;
        if (mx > 0 && Math.abs(mx) > 1.5 * Math.abs(my)) {
          locked = true;
          // Non passif seulement une fois le geste reconnu comme horizontal.
          el.addEventListener('touchmove', blockScroll, { passive: false });
        } else {
          tracking = false;
          return;
        }
      }
      dx = Math.max(0, mx);
      if (!reduceMotion) {
        el.style.transition = 'none';
        el.style.transform = `translateX(${dx}px)`;
      }
    };

    const onEnd = (e: TouchEvent) => {
      if (!tracking) return;
      const wasLocked = locked;
      stop();
      if (!wasLocked) return;
      const elapsed = Math.max(1, e.timeStamp - startTime);
      const commit = dx > el.clientWidth * DISTANCE_RATIO || dx / elapsed > VELOCITY_PX_MS;
      if (!commit) {
        el.style.transition = `transform ${SLIDE_MS}ms ease-out`;
        el.style.transform = '';
        return;
      }
      if (reduceMotion) {
        window.history.back();
        return;
      }
      el.style.transition = `transform ${SLIDE_MS}ms ease-out`;
      el.style.transform = 'translateX(100%)';
      timer = setTimeout(() => {
        window.history.back();
        // Repli si la navigation n'aboutit pas (le pathname remet deja en place).
        timer = setTimeout(() => {
          el.style.transition = 'none';
          el.style.transform = '';
        }, 600);
      }, SLIDE_MS);
    };

    const onCancel = () => {
      if (!tracking) return;
      stop();
      el.style.transition = `transform ${SLIDE_MS}ms ease-out`;
      el.style.transform = '';
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      el.removeEventListener('touchmove', blockScroll);
      if (timer) clearTimeout(timer);
      el.style.transition = 'none';
      el.style.transform = '';
    };
  }, [platform, standalone, stack, canGoBack, containerRef]);

  return null;
}
