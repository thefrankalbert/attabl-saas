'use client';

import { useEffect, useRef, useState } from 'react';

const DELAY_MS = 2400;

/**
 * Mot qui defile en boucle (effet de rouleau). Le premier mot est celui du rendu
 * serveur et le seul lu par les lecteurs d'ecran. Un seul tour puis arret sur le
 * premier mot (WCAG 2.2.2) ; sans mouvement (reduced-motion), il reste fixe.
 * Le tour ne demarre que quand le mot entre a l'ecran (il est en bas de page).
 */
export function RotatingWord({ words }: { words: string[] }) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (visible || !root.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisible(true);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (
      !visible ||
      words.length < 2 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % words.length);
    }, DELAY_MS);
    const stop = setTimeout(() => clearInterval(timer), DELAY_MS * words.length + 100);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [visible, words.length]);

  return (
    <span ref={root} className="home-roulette">
      <span className="sr-only">{words[0]}</span>
      {words.map((word, i) => {
        const offset = (i - index + words.length) % words.length;
        // 0 : visible, derniere : vient de sortir par le haut, autres : en attente par le bas
        const state = offset === 0 ? 'now' : offset === words.length - 1 ? 'out' : 'wait';
        return (
          <span key={i} aria-hidden="true" data-etat={state} className="home-roulette-mot">
            {word}
          </span>
        );
      })}
    </span>
  );
}
