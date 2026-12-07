'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import ImageTrail, { ImageTrailItem } from '@/components/shared/ImageTrail';
import { MOSAIC_TILES } from './motion/motion-math';

/** Section du CTA final : trainee de photos au pointeur (Image Trail, Fancy Components). */
export function CtaTrail({ children }: { children: ReactNode }) {
  return (
    <section
      className="relative isolate overflow-hidden bg-nuit text-white"
      aria-labelledby="fin-titre"
    >
      <Image
        src="/marketing/home/pour-qui/salle.webp"
        alt=""
        fill
        sizes="100vw"
        className="-z-20 object-cover object-[72%_30%] sm:object-[50%_25%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-linear-to-t from-black/90 via-black/55 to-black/10"
      />
      {/* isolate : les z-index de la traînée (parfois négatifs) restent au-dessus de la photo */}
      <ImageTrail
        className="isolate z-0"
        repeatChildren={1}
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
              src={`/marketing/home/mosaique/${tile}.webp`}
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
