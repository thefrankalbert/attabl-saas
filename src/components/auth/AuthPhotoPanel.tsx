'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { PauseIcon, PlayIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AUTH_SCENES, useAuthSceneOverride, type AuthScene } from './auth-scenes';

const SLIDE_MS = 6000;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

// ponytail: module-level memory so the slideshow keeps its photo when the
// visitor goes from /login to /signup. They are two routes with two layouts, so
// the shell is remounted on the way; a shared route-group layout would keep it
// mounted, at the price of moving the route folders.
let savedIndex = 0;
let savedReach = 0;
let savedPaused = false;

function subscribeReducedMotion(notify: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
}

const subscribeNever = () => () => {};

/**
 * Photo side of the auth frame: full-screen photo from 1024px, banner below.
 * From 1024px the sentence is centred in the right half (owner's choice on
 * 2026-11-23; the mock-up had it at the bottom), with a soft shadow because it
 * then sits on the subject of the photo, sometimes on a light area.
 * One photo is fixed; several make a slideshow (0.8s fade, one photo every 6s,
 * pause button). With reduced motion the first photo stays and there is no
 * button. The first photo is the only one preloaded: each following photo is
 * requested one slide ahead, so the others never delay the first paint.
 */
export function AuthPhotoPanel({ scene: sceneProp }: { scene: AuthScene }) {
  const t = useTranslations('authShell');
  const tForm = useTranslations('auth.form');
  const scene = useAuthSceneOverride() ?? sceneProp;
  const photos = AUTH_SCENES[scene];
  const count = photos.length;

  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
  const [slide, setSlide] = useState(() => ({ index: savedIndex, reach: savedReach }));
  const [paused, setPaused] = useState(() => savedPaused);

  const isSlideshow = count > 1 && !reducedMotion;
  const running = isSlideshow && !paused;
  const active = isSlideshow && hydrated ? slide.index % count : 0;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSlide((current) => {
        const index = (current.index + 1) % count;
        return { index, reach: Math.max(current.reach, index) };
      });
    }, SLIDE_MS);
    return () => window.clearInterval(timer);
  }, [running, count]);

  useEffect(() => {
    if (count > 1) {
      savedIndex = slide.index;
      savedReach = slide.reach;
    }
  }, [count, slide]);

  const togglePause = () => {
    savedPaused = !paused;
    setPaused(!paused);
  };

  return (
    // Sur telephone, bandeau compact (24 % de la hauteur), masque sous 700 px:
    // a 38 % il poussait le bouton "Creer mon compte" sous l'ecran en 375x812
    // (audit d'equipe du 2026-11-27, onboarding #4). Bureau inchange.
    <aside
      aria-label={t('photoLabel')}
      className="relative order-1 h-[24svh] min-h-[150px] overflow-hidden max-lg:[@media(max-height:700px)]:hidden lg:absolute lg:inset-0 lg:h-auto lg:min-h-0"
    >
      {/* Parent POSITIONNE des images `fill` (Next/Image l'exige, sinon avertissement
          en console). `absolute inset-0` couvre exactement l'aside, qui etait deja
          le bloc de reference des images: le rendu ne change pas. */}
      <div className="absolute inset-0" aria-hidden="true">
        {photos.map((src, i) =>
          i === 0 || (isSlideshow && hydrated && i <= slide.reach + 1) ? (
            <Image
              key={src}
              src={src}
              alt=""
              fill
              // Ne PAS passer en fetchPriority="high" (essaye le 2026-11-27, PR
              // #493, annule): la photo arrivait deja avant la feuille de style,
              // qui fixe seule le premier affichage. En priorite haute elle lui
              // prenait du debit: Lighthouse mobile /login 81 -> 73.
              preload={i === 0}
              sizes="100vw"
              className={cn(
                'object-cover transition-opacity duration-[800ms] ease-in-out motion-reduce:transition-none',
                i === active ? 'opacity-100' : 'opacity-0',
              )}
            />
          ) : null,
        )}
      </div>
      <div className="auth-voile absolute inset-0" aria-hidden="true" />
      <div
        className="pointer-events-none absolute inset-0 bg-[url(/auth/grain-256.webp)] bg-[length:256px] bg-repeat opacity-35 mix-blend-overlay"
        aria-hidden="true"
      />

      <div className="absolute inset-x-0 bottom-0 px-5 pb-12 lg:inset-y-0 lg:left-1/2 lg:right-0 lg:flex lg:items-center lg:justify-center lg:px-16 lg:pb-0">
        <p className="auth-serif max-w-[16ch] text-[30px] leading-[1.05] tracking-[-0.01em] text-balance text-white sm:text-[38px] lg:max-w-[15ch] lg:text-center lg:text-[48px] lg:[text-shadow:0_2px_28px_rgba(0,0,0,0.6),0_1px_3px_rgba(0,0,0,0.4)]">
          {t(`phrases.${scene}`)}
        </p>
      </div>

      {/* D1, a partir de 1024px: conditions et confidentialite en bas du panneau
          photo, sans allonger la carte (voir AuthForm). */}
      <p className="absolute bottom-5 left-1/2 right-20 hidden text-center lg:block">
        <span className="inline-block rounded-full bg-black/55 px-3 py-1.5 text-xs text-white">
          {tForm.rich('legalNotice', {
            terms: (chunks) => (
              <Link href="/legal" className="underline underline-offset-2 hover:text-white">
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href="/privacy" className="underline underline-offset-2 hover:text-white">
                {chunks}
              </Link>
            ),
          })}
        </span>
      </p>

      {isSlideshow && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={togglePause}
          aria-label={paused ? t('play') : t('pause')}
          className="absolute right-4 top-4 h-10 w-10 rounded-full bg-black/45 text-white opacity-85 hover:bg-black/60 hover:text-white focus-visible:ring-2 focus-visible:ring-white lg:bottom-4 lg:top-auto"
        >
          {paused ? (
            <HugeiconsIcon
              icon={PlayIcon}
              size={14}
              strokeWidth={1.5}
              className="h-3.5 w-3.5 fill-current"
              aria-hidden="true"
            />
          ) : (
            <HugeiconsIcon
              icon={PauseIcon}
              size={14}
              strokeWidth={1.5}
              className="h-3.5 w-3.5 fill-current"
              aria-hidden="true"
            />
          )}
        </Button>
      )}
    </aside>
  );
}
