'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { startPhotoReveal } from './motion/photo-reveal';
import { startRevealMotion } from './motion/reveal-motion';

/** Mouvement des sections sous la scene. Les textes restent rendus cote serveur. */
export function HomeMotion({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Le changement de langue remplace les mots sans remonter la page.
  const locale = useLocale();

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stopReveal = startRevealMotion(root);
    const stopPhotos = startPhotoReveal(root);
    return () => {
      stopReveal();
      stopPhotos();
    };
  }, [locale]);

  return <div ref={rootRef}>{children}</div>;
}
