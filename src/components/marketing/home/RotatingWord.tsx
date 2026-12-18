'use client';

import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { useInView, useReducedMotion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import { PauseIcon, PlayIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { WordRotate } from '@/components/shared/WordRotate';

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
  const icon = paused ? PlayIcon : PauseIcon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={paused ? play : pause}
      className="absolute right-3 bottom-3 z-10 size-11 rounded-full text-white/80 hover:bg-white/15 hover:text-white motion-reduce:hidden"
    >
      <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} aria-hidden="true" />
    </Button>
  );
}

/**
 * Mot qui tourne dans le titre (Word Rotate de Magic UI). Le premier mot est le
 * seul lu par les lecteurs d'ecran. Fixe si mouvement reduit ; ne tourne que
 * lorsqu'il est a l'ecran.
 */
export function RotatingWord({ words }: { words: string[] }) {
  const { paused } = useContext(Rotation);
  const reduced = useReducedMotion();
  const root = useRef<HTMLSpanElement>(null);
  const visible = useInView(root);

  return (
    <span ref={root}>
      <span className="sr-only">{words[0]}</span>
      <WordRotate
        words={words}
        duration={2400}
        paused={paused || !visible || !!reduced}
        className="justify-items-start align-top"
      />
    </span>
  );
}
