'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { parseDepth, resolveDepth, withDepth, type DepthTrack } from '@/lib/nav-depth';

const currentKey = () => window.location.pathname + window.location.search;

/**
 * Memoire de navigation de la coque:
 * - profondeur d'ecrans internes rangee dans `history.state` de chaque entree
 *   (`history.length` est faux quand on arrive depuis WhatsApp ou Google, et un
 *   compteur de session serait partage entre onglets et restaurants), pour
 *   savoir si "Retour" reste dans l'app;
 * - position de defilement de `main#main-content` par URL, restauree quand on
 *   revient sur un ecran par l'historique (Next ne restaure pas le defilement
 *   d'un element).
 */
export function useNavigationMemory(pathname: string | null) {
  const scrollKeyRef = useRef<string | null>(null);
  const poppedToRef = useRef<string | null>(null);
  const trackRef = useRef<DepthTrack | null>(null);
  const replaceRef = useRef<{ length: number; depth: number } | null>(null);
  const positions = useRef(new Map<string, number>());

  /** Marque l'entree courante de sa profondeur si Next vient de la creer. */
  const reconcile = useCallback((traversal = false) => {
    const state = window.history.state;
    const key = currentKey();
    const pending = replaceRef.current;
    replaceRef.current = null;
    const entry = parseDepth(state);
    const depth = resolveDepth({
      entry,
      previous: trackRef.current,
      key,
      replaced: pending && pending.length === window.history.length ? pending.depth : null,
      traversal,
    });
    if (entry === null) window.history.replaceState(withDepth(state, depth), '');
    trackRef.current = { key, depth };
    return depth;
  }, []);

  useEffect(() => {
    const onPop = () => {
      replaceRef.current = null;
      reconcile(true);
      const key = currentKey();
      // Fermeture d'une couche: meme URL, rien a restaurer.
      if (key !== scrollKeyRef.current) poppedToRef.current = key;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [reconcile]);

  useEffect(() => {
    const main = document.getElementById('main-content');
    if (!main) return;
    const onScroll = () => {
      if (scrollKeyRef.current !== null)
        positions.current.set(scrollKeyRef.current, main.scrollTop);
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, []);

  // Layout effect: la cle change au commit, avant que le navigateur n'envoie
  // l'evenement de defilement provoque par Next (sinon la position de l'ancien
  // ecran serait ecrasee par 0).
  useLayoutEffect(() => {
    reconcile();
    const key = currentKey();
    const previous = scrollKeyRef.current;
    scrollKeyRef.current = key;
    const popped = poppedToRef.current === key;
    poppedToRef.current = null;
    if (previous === null || previous === key || !popped) return;

    const target = positions.current.get(key) ?? 0;
    if (target === 0) return;
    let frame = 0;
    let tries = 0;
    // Le contenu arrive parfois apres le commit (liste chargee par le client):
    // on attend qu'il soit assez haut, sans insister plus d'une demi-seconde.
    const restore = () => {
      const main = document.getElementById('main-content');
      if (!main) return;
      if (main.scrollHeight - main.clientHeight >= target || tries++ > 30) {
        main.scrollTop = target;
        return;
      }
      frame = requestAnimationFrame(restore);
    };
    restore();
    return () => cancelAnimationFrame(frame);
  }, [pathname, reconcile]);

  /** A appeler juste avant un `router.replace`: l'entree remplacee garde sa profondeur. */
  const markReplace = useCallback(() => {
    replaceRef.current = {
      length: window.history.length,
      depth: parseDepth(window.history.state) ?? trackRef.current?.depth ?? 0,
    };
  }, []);

  const canGoBack = useCallback(() => reconcile(false) > 0, [reconcile]);
  return { canGoBack, markReplace };
}
