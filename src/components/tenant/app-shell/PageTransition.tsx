'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { useAppShell } from './app-shell-context';

/**
 * Fondu d'entree a chaque changement d'ecran (cle = pathname: `/orders` ->
 * `/orders/[id]` compte, un simple `?table=` non). Opacite seulement: aucune
 * translation, qui ferait de ce wrapper le bloc conteneur des elements `fixed`.
 * Le premier rendu n'est jamais anime (rien de cache avant l'hydratation).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { platform } = useAppShell();
  const reduceMotion = useReducedMotion();

  const [lastPath, setLastPath] = useState(pathname);
  const [hasNavigated, setHasNavigated] = useState(false);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setHasNavigated(true);
  }

  return (
    <motion.div
      key={pathname}
      className="h-full"
      initial={hasNavigated && !reduceMotion ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={{ duration: platform === 'android' ? 0.28 : 0.2, ease: [0.2, 0, 0, 1] }}
    >
      {children}
    </motion.div>
  );
}
