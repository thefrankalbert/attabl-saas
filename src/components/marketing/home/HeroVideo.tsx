'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

// Arriere-plan anime du hero : la cuisine vit, le maitre d'hotel reste fige
// (il est recolle depuis la photo, donc identique pixel pour pixel a l'affiche).
export const HERO_VIDEO_WIDE = '/marketing/home/hero-service-1080.mp4';
export const HERO_VIDEO_NARROW = '/marketing/home/hero-service-720.mp4';

type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean } };

/**
 * La photo reste dessous et s'affiche seule tant que la video ne joue pas.
 * Pas de video en mouvement reduit ni en mode economie de donnees : la source
 * n'est meme pas posee, donc rien n'est telecharge.
 */
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = (navigator as NavigatorWithConnection).connection?.saveData === true;
    if (reduced || saveData) return;

    const onPlaying = () => setPlaying(true);
    video.addEventListener('playing', onPlaying);
    video.muted = true;
    video.src = window.matchMedia('(min-width: 1024px)').matches
      ? HERO_VIDEO_WIDE
      : HERO_VIDEO_NARROW;
    // Lecture refusee (economie d'energie, navigateur strict) : la photo reste.
    video.play().catch(() => undefined);

    return () => {
      video.removeEventListener('playing', onPlaying);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, []);

  return (
    <video
      ref={ref}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden="true"
      tabIndex={-1}
      data-hero-video
      className={cn(
        'absolute inset-0 h-full w-full object-cover transition-opacity duration-700',
        playing ? 'opacity-100' : 'opacity-0',
      )}
    />
  );
}
