'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, type MotionProps } from 'framer-motion';

import { cn } from '@/lib/utils';

/*
 * Word Rotate de Magic UI (https://magicui.design/docs/components/word-rotate).
 * Adapte : en ligne dans un titre (span), largeur fixe egale au mot le plus long
 * pour que le texte autour ne bouge jamais, pause, premier mot sans animation,
 * ancien et nouveau mot enchaines (jamais de case vide).
 */
interface WordRotateProps {
  words: string[];
  duration?: number;
  paused?: boolean;
  motionProps?: MotionProps;
  className?: string;
}

export function WordRotate({
  words,
  duration = 2500,
  paused = false,
  motionProps = {
    initial: { opacity: 0, y: '-100%' },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: '100%' },
    transition: { duration: 0.3, ease: 'easeOut' },
  },
  className,
}: WordRotateProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (paused) return;
    const interval = setInterval(() => setIndex((i) => (i + 1) % words.length), duration);
    return () => clearInterval(interval);
  }, [paused, words.length, duration]);

  return (
    <span className={cn('inline-grid overflow-hidden', className)}>
      {words.map((word) => (
        // Mots de reservation en CSS: le titre ne contient pas tous les mots colles.
        <span
          key={word}
          aria-hidden="true"
          data-reserve={word}
          className="invisible [grid-area:1/1] before:content-[attr(data-reserve)]"
        />
      ))}
      <AnimatePresence initial={false}>
        <motion.span
          key={words[index]}
          data-mot-actif
          aria-hidden="true"
          data-texte={words[index]}
          className="[grid-area:1/1] before:content-[attr(data-texte)]"
          {...motionProps}
        />
      </AnimatePresence>
    </span>
  );
}
