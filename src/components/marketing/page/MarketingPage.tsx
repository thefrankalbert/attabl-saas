import type { ReactNode } from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';

/*
 * Kit de mise en page des sous-pages vitrine, aligne sur la page d'accueil
 * (titres DM Serif via font-titre, surtitre mono, tokens encre/trait/gris)
 * et sur la refonte du SaaS (tuile d'icone Hugeicons, trait 1.5).
 * Aucun etat client: utilisable depuis un composant serveur ou client.
 */

export const PAGE_CONTAINER = 'mx-auto w-full max-w-[1440px] px-5 lg:px-8';

export const CTA_PRIMARY =
  'inline-flex h-11 items-center justify-center rounded-full bg-encre px-6 text-[15px] font-medium text-white transition-colors hover:bg-black dark:bg-white dark:text-encre dark:hover:bg-white/90';

export const CTA_LINK =
  'inline-flex min-h-11 w-fit items-center text-[15px] font-medium underline decoration-1 underline-offset-[6px] hover:decoration-2';

export const MUTED = 'text-encre/70 dark:text-white/70';

/** En-tete editorial d'une sous-page: aligne a gauche, colonne laterale optionnelle. */
export function PageIntro({
  eyebrow,
  title,
  lead,
  aside,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('border-b border-trait', className)}>
      <div className={cn(PAGE_CONTAINER, 'pb-12 pt-14 sm:pt-20 lg:pb-16 lg:pt-24')}>
        <div
          className={cn(
            'grid gap-10',
            aside && 'lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end lg:gap-20',
          )}
        >
          <div className="min-w-0">
            {eyebrow ? (
              <p className="surtitre text-encre/60 dark:text-white/60">{eyebrow}</p>
            ) : null}
            <h1 className="mt-4 max-w-[18ch] text-balance font-titre text-[40px] leading-[1.03] tracking-[-0.015em] text-encre sm:text-[56px] lg:text-[64px] dark:text-white">
              {title}
            </h1>
            {lead ? (
              <p
                className={cn('mt-5 max-w-[56ch] text-[17px] leading-[1.55] sm:text-[19px]', MUTED)}
              >
                {lead}
              </p>
            ) : null}
          </div>
          {aside ? <div className="min-w-0">{aside}</div> : null}
        </div>
        {children ? <div className="mt-10">{children}</div> : null}
      </div>
    </section>
  );
}

/** Titre de section (h2) dans le meme registre que l'accueil. */
export function SectionHeading({
  id,
  eyebrow,
  title,
  lead,
  className,
}: {
  id?: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      {eyebrow ? <p className="surtitre text-encre/60 dark:text-white/60">{eyebrow}</p> : null}
      <h2
        id={id}
        className="mt-3 text-balance font-titre text-[32px] leading-[1.05] tracking-[-0.015em] text-encre sm:text-[44px] dark:text-white"
      >
        {title}
      </h2>
      {lead ? (
        <p className={cn('mt-4 max-w-[60ch] text-[16px] leading-[1.6] sm:text-[17px]', MUTED)}>
          {lead}
        </p>
      ) : null}
    </div>
  );
}

/** Tuile d'icone de la refonte (meme forme que IconTile du tableau de bord), en tokens vitrine. */
export function MarketingIconTile({
  icon,
  size = 'md',
  className,
}: {
  icon: IconSvgElement;
  size?: 'md' | 'sm';
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg border border-trait bg-gradient-to-b from-white to-gris text-encre/70 shadow-xs dark:from-white/[0.06] dark:to-white/[0.02] dark:text-white/70',
        size === 'md' ? 'size-10' : 'size-9',
        className,
      )}
    >
      <HugeiconsIcon icon={icon} size={size === 'md' ? 20 : 18} strokeWidth={1.5} />
    </div>
  );
}
