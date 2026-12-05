'use client';

import { useCallback, type PointerEvent } from 'react';
import { useAppShell } from '@/components/tenant/app-shell/app-shell-context';

const RIPPLE_MS = 450;

/**
 * Onde Material au toucher, sur Android seulement (Web Animations API: aucune
 * feuille CSS a toucher). L'element qui porte le gestionnaire doit etre
 * `relative overflow-hidden`. Sur iOS, la surbrillance d'appui est faite en CSS.
 */
export function useRipple() {
  const { platform } = useAppShell();

  return useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (platform !== 'android') return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const host = e.currentTarget;
      const rect = host.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2;
      const wave = document.createElement('span');
      Object.assign(wave.style, {
        position: 'absolute',
        left: `${e.clientX - rect.left - size / 2}px`,
        top: `${e.clientY - rect.top - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '9999px',
        backgroundColor: 'currentColor',
        opacity: '0.12',
        pointerEvents: 'none',
      });
      host.appendChild(wave);
      const animation = wave.animate(
        [
          { transform: 'scale(0)', opacity: 0.12 },
          { transform: 'scale(1)', opacity: 0 },
        ],
        { duration: RIPPLE_MS, easing: 'ease-out' },
      );
      animation.onfinish = () => wave.remove();
      animation.oncancel = () => wave.remove();
    },
    [platform],
  );
}
