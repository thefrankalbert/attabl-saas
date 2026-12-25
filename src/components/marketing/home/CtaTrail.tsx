'use client';

import Image from 'next/image';
import type { MouseEvent, ReactNode } from 'react';
import ImageTrail, { ImageTrailItem } from '@/components/shared/ImageTrail';
import { MOSAIC_TILES, MOTION_QUERY, mosaicSrc } from './motion/motion-math';

// Marge autour du texte : 60 px, plus la demi-taille d'une photo (160 x 200), centree sur le pointeur.
const MARGIN_X = 60 + 80;
const MARGIN_Y = 60 + 100;
const FINE_POINTER = `${MOTION_QUERY} and (hover: hover) and (pointer: fine)`;

/**
 * Le mouvement n'atteint pas la trainee (donc aucune photo n'apparait) si le pointeur
 * n'est pas fin ou si une photo centree sur lui toucherait la marge de 60 px autour du
 * bloc [data-zone-texte] : jamais de photo sous le titre ni sous les boutons.
 */
function keepAwayFromText(event: MouseEvent<HTMLElement>) {
  const text = event.currentTarget.querySelector('[data-zone-texte]');
  if (!text || !window.matchMedia(FINE_POINTER).matches) {
    event.stopPropagation();
    return;
  }
  const box = text.getBoundingClientRect();
  const { clientX: x, clientY: y } = event;
  if (
    x > box.left - MARGIN_X &&
    x < box.right + MARGIN_X &&
    y > box.top - MARGIN_Y &&
    y < box.bottom + MARGIN_Y
  ) {
    event.stopPropagation();
  }
}

/** Section du CTA final : trainee de photos au pointeur fin (Image Trail, Fancy Components). */
export function CtaTrail({ children, imageAlt }: { children: ReactNode; imageAlt: string }) {
  return (
    <section
      className="relative isolate overflow-hidden bg-nuit text-white"
      onMouseMoveCapture={keepAwayFromText}
      aria-labelledby="fin-titre"
    >
      <Image
        src="/marketing/home/pour-qui/salle.webp"
        alt={imageAlt}
        fill
        sizes="100vw"
        className="-z-20 object-cover object-[72%_30%] sm:object-[50%_25%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 via-black/55 to-black/10"
      />
      {/* isolate : la trainee reste dans son propre empilement, au-dessus de la photo de fond */}
      <ImageTrail
        className="isolate z-0"
        repeatChildren={1}
        intensity={1}
        threshold={140}
        keyframes={{ opacity: [0, 1, 1, 0], scale: [0.85, 1, 1, 0.95] }}
        keyframesOptions={{
          opacity: { duration: 1.4, times: [0, 0.15, 0.65, 1] },
          scale: { duration: 1.4 },
        }}
      >
        {MOSAIC_TILES.slice(0, 8).map((tile) => (
          <ImageTrailItem
            key={tile}
            aria-hidden="true"
            className="pointer-events-none motion-reduce:!hidden [@media(hover:none)]:!hidden"
          >
            <Image
              src={mosaicSrc(tile)}
              alt=""
              width={160}
              height={200}
              className="h-[200px] w-[160px] rounded-lg object-cover shadow-2xl"
            />
          </ImageTrailItem>
        ))}
        <div className="relative z-20">{children}</div>
      </ImageTrail>
    </section>
  );
}
