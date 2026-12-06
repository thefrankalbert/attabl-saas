'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';

const DELAY_MS = 2400;

const Rotation = createContext({ paused: false, toggle: () => {} });

/** Partage la pause entre le mot (dans le titre) et son bouton (hors du titre). */
export function RotationProvider({ children }: { children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <Rotation.Provider value={{ paused, toggle: () => setPaused((p) => !p) }}>
      {children}
    </Rotation.Provider>
  );
}

/** WCAG 2.2.2 : la boucle est sans fin, ce bouton permet de l'arreter. */
export function RotationToggle({ pause, play }: { pause: string; play: string }) {
  const { paused, toggle } = useContext(Rotation);
  const Icon = paused ? Play : Pause;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={paused ? play : pause}
      className="absolute right-3 bottom-3 z-10 size-11 rounded-full text-white/80 hover:bg-white/15 hover:text-white motion-reduce:hidden"
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

/**
 * Mot qui defile en boucle (effet de rouleau). Le premier mot est celui du rendu
 * serveur et le seul lu par les lecteurs d'ecran. Sans mouvement (reduced-motion),
 * il reste fixe. Le defilement ne demarre que quand le mot entre a l'ecran.
 */
export function RotatingWord({ words }: { words: string[] }) {
  const { paused } = useContext(Rotation);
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
      paused ||
      !visible ||
      words.length < 2 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % words.length), DELAY_MS);
    return () => clearInterval(timer);
  }, [paused, visible, words.length]);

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
