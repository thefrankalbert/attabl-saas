'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import { Megaphone01Icon } from '@hugeicons/core-free-icons';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from '@/components/ui/carousel';
import { splitInSentences } from '@/lib/utils/split-in-sentences';

export interface AnnouncementLine {
  id: string;
  title: string;
  description: string | null;
}

/** Hauteur d'une ligne de texte, la meme que `leading-[18px]`. */
const LINE_PX = 18;
const LINE_MS = 4000;
/** Temps minimal d'une annonce a l'ecran. */
const ANNOUNCEMENT_MS = 5000;

interface TickerProps {
  text: string;
  active: boolean;
  onDone: () => void;
}

/**
 * Le texte defile ligne par ligne, comme un bandeau de television. C'est le
 * navigateur qui coupe les lignes selon la largeur de l'ecran; chaque phrase
 * commence sur sa ligne et `text-balance` evite le mot seul a la fin.
 */
function TickerText({ text, active, onDone }: TickerProps) {
  const [step, setStep] = useState(0);
  const [lines, setLines] = useState(1);
  const measure = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = measure.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setLines(Math.max(1, Math.round(node.offsetHeight / LINE_PX)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // La largeur peut changer (rotation): on reste dans les lignes existantes.
  const line = Math.min(step, lines - 1);

  useEffect(() => {
    if (!active) return;
    // Immobile pour qui a demande moins d'animations (reglage du telephone).
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const wait = lines === 1 ? ANNOUNCEMENT_MS : LINE_MS;
    const id = setTimeout(() => {
      if (line < lines - 1) setStep(line + 1);
      else {
        setStep(0);
        onDone();
      }
    }, wait);
    return () => clearTimeout(id);
  }, [active, line, lines, onDone]);

  const sentences = splitInSentences(text).map((sentence, index) => (
    <span key={index} className="block text-balance">
      {sentence}
    </span>
  ));

  return (
    <div className="relative text-white/75 leading-[18px]">
      {/* Texte entier pour les lecteurs d'ecran et qui refuse les animations. */}
      <p className="sr-only motion-reduce:not-sr-only">{text}</p>
      <div aria-hidden className="motion-reduce:hidden">
        <div ref={measure} className="invisible absolute inset-x-0 top-0">
          {sentences}
        </div>
        <div className="h-[18px] overflow-hidden">
          {/* La ligne descend et disparait, la suivante remonte du bas. */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={line}
              data-ticker-line={line}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.45, ease: 'easeInOut' }}
              className="h-[18px] overflow-hidden"
            >
              <div style={{ marginTop: -line * LINE_PX }}>{sentences}</div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

/** Une seule annonce a la fois: elle reste le temps d'etre lue, et se glisse au doigt. */
export function AnnouncementCarousel({
  items,
  label,
}: {
  items: AnnouncementLine[];
  label: string;
}) {
  // Ces deux ecrans n'ont qu'un message a faire passer.
  const hidden = /\/(welcome|order-confirmed)$/.test(usePathname() ?? '');
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const goNext = useCallback(() => api?.scrollNext(), [api]);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    api.on('select', onSelect);
    return () => {
      api.off('select', onSelect);
    };
  }, [api]);

  if (hidden) return null;

  return (
    <div
      role="region"
      aria-label={label}
      className="flex shrink-0 items-center gap-2 bg-[var(--color-ink)] px-4 py-2 text-white"
    >
      <HugeiconsIcon
        icon={Megaphone01Icon}
        size={16}
        strokeWidth={1.5}
        className="h-4 w-4 shrink-0"
        aria-hidden
      />
      <Carousel setApi={setApi} opts={{ loop: true }} className="min-w-0 flex-1">
        <CarouselContent>
          {items.map((a, index) => (
            <CarouselItem key={a.id} className="text-[12.5px]">
              <p className="truncate font-semibold leading-[18px]">{a.title}</p>
              {/* Sans description, le titre seul reste le temps habituel. */}
              <TickerText
                // La cle remet le texte au debut a chaque retour de l'annonce.
                key={index === current ? 'active' : 'idle'}
                text={a.description ?? ''}
                active={index === current}
                onDone={goNext}
              />
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
    </div>
  );
}
