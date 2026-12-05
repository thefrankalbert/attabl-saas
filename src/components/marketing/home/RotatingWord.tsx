'use client';

import { useEffect, useState } from 'react';

const DELAY_MS = 2400;

/**
 * Mot qui defile en boucle (effet de rouleau). Le premier mot est celui du rendu
 * serveur et le seul lu par les lecteurs d'ecran. Un seul tour puis arret sur le
 * premier mot (WCAG 2.2.2) ; sans mouvement (reduced-motion), il reste fixe.
 * suffix : ponctuation collee a chaque mot, pour qu'elle defile avec lui.
 */
export function RotatingWord({ words, suffix = '' }: { words: string[]; suffix?: string }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (words.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % words.length);
    }, DELAY_MS);
    const stop = setTimeout(() => clearInterval(timer), DELAY_MS * words.length + 100);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [words.length]);

  return (
    <span className="home-roulette">
      <span className="sr-only">{words[0] + suffix}</span>
      {words.map((word, i) => {
        const offset = (i - index + words.length) % words.length;
        // 0 : visible, derniere : vient de sortir par le haut, autres : en attente par le bas
        const state = offset === 0 ? 'now' : offset === words.length - 1 ? 'out' : 'wait';
        return (
          <span key={i} aria-hidden="true" data-etat={state} className="home-roulette-mot">
            {word + suffix}
          </span>
        );
      })}
    </span>
  );
}
