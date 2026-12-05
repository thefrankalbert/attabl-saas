import type { ReactNode } from 'react';
import Link from 'next/link';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { Restaurant01Icon } from '@hugeicons/core-free-icons';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';

/**
 * Ecran d'erreur (404, 500, indisponible) dans la charte de chaque perimetre:
 * - `public`: site vitrine (Geist, encre, titre serif), page autonome plein ecran.
 * - `admin`: rendu DANS le shell admin (tokens app-*, carte). La tuile IconTile
 *   est passee par la page en `media`: l'importer ici ferait entrer un composant
 *   admin dans la zone CSS publique (zones-css.test.ts).
 * - `storefront`: espace client du restaurant (blanc, bouton a la couleur du
 *   restaurant via --brand-cta, repli encre hors du layout de la vitrine).
 */
type Variant = 'public' | 'admin' | 'storefront';

interface ErrorLayoutProps {
  variant: Variant;
  /** Surtitre de la variante publique (ex: "Erreur 404"). */
  eyebrow?: string;
  /** Icone de la variante storefront. */
  icon?: IconSvgElement;
  /** Visuel de la variante admin (une IconTile). */
  media?: ReactNode;
  title: string;
  description: string;
  actions?: ReactNode;
  /** Contenu sous les actions (liens utiles, message de developpement). */
  footer?: ReactNode;
  className?: string;
}

function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2 text-encre dark:text-white">
      <span className="inline-flex size-[30px] items-center justify-center rounded-[8px] bg-encre text-white dark:bg-white dark:text-encre">
        <HugeiconsIcon icon={Restaurant01Icon} size={17} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span className="text-[20px] font-semibold tracking-[-0.03em]">Attabl</span>
    </span>
  );
}

export function ErrorLayout({
  variant,
  eyebrow,
  icon,
  media,
  title,
  description,
  actions,
  footer,
  className,
}: ErrorLayoutProps) {
  if (variant === 'public') {
    return (
      <div
        className={cn(
          'flex min-h-dvh flex-col overflow-x-clip bg-white font-[family-name:var(--font-geist-sans)] text-encre dark:bg-nuit dark:text-white',
          className,
        )}
      >
        <header className="flex h-16 shrink-0 items-center px-5 lg:px-8">
          <Link href="/" aria-label="Attabl">
            <BrandMark />
          </Link>
        </header>
        <main className="flex min-w-0 flex-1 items-center justify-center px-5 pb-16 pt-6">
          <Empty className="max-w-2xl gap-8 p-0 md:p-0">
            <EmptyHeader className="max-w-2xl gap-0">
              {eyebrow ? (
                <p className="surtitre text-encre/60 dark:text-white/60">{eyebrow}</p>
              ) : null}
              <EmptyTitle
                role="heading"
                aria-level={1}
                className="mt-4 text-balance font-titre text-[40px] font-normal leading-[1.03] tracking-[-0.015em] sm:text-[56px]"
              >
                {title}
              </EmptyTitle>
              <EmptyDescription className="mt-5 max-w-[52ch] text-[17px] leading-[1.55] text-encre/70 sm:text-[19px] dark:text-white/70">
                {description}
              </EmptyDescription>
            </EmptyHeader>
            {actions ? (
              <EmptyContent className="max-w-none flex-col gap-3 sm:flex-row sm:justify-center">
                {actions}
              </EmptyContent>
            ) : null}
            {footer}
          </Empty>
        </main>
      </div>
    );
  }

  if (variant === 'admin') {
    return (
      <div className={cn('flex h-full min-w-0 items-center justify-center p-4 sm:p-6', className)}>
        <Card className="w-full max-w-md">
          <Empty className="gap-6 p-6 md:p-8">
            <EmptyHeader>
              {media ? <EmptyMedia>{media}</EmptyMedia> : null}
              <EmptyTitle role="heading" aria-level={1} className="text-app-text">
                {title}
              </EmptyTitle>
              <EmptyDescription className="text-app-text-secondary">{description}</EmptyDescription>
            </EmptyHeader>
            {actions ? (
              <EmptyContent className="flex-col-reverse gap-2 sm:flex-row sm:justify-center">
                {actions}
              </EmptyContent>
            ) : null}
            {footer}
          </Empty>
        </Card>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'tenant-client flex h-full min-w-0 flex-col items-center justify-center bg-white px-6 py-10',
        className,
      )}
    >
      <Empty className="w-full max-w-sm gap-8 p-0 md:p-0">
        <EmptyHeader className="gap-3">
          {icon ? (
            <EmptyMedia className="mb-3 size-20 rounded-full bg-[var(--color-surface-alt)] text-[var(--color-ink)]">
              <HugeiconsIcon icon={icon} size={34} strokeWidth={1.5} />
            </EmptyMedia>
          ) : null}
          <EmptyTitle
            role="heading"
            aria-level={1}
            className="text-[22px] font-semibold tracking-[-0.4px] text-[var(--color-ink)]"
          >
            {title}
          </EmptyTitle>
          <EmptyDescription className="text-[15px] leading-relaxed text-[var(--color-ink-muted)]">
            {description}
          </EmptyDescription>
        </EmptyHeader>
        {actions ? <EmptyContent className="max-w-none gap-2.5">{actions}</EmptyContent> : null}
        {footer}
      </Empty>
    </div>
  );
}

/** Classes des boutons de la variante publique (memes que les CTA de la vitrine). */
export const PUBLIC_CTA_PRIMARY =
  'h-11 rounded-full bg-encre px-6 text-[15px] font-medium text-white hover:bg-black dark:bg-white dark:text-encre dark:hover:bg-white/90';
export const PUBLIC_CTA_SECONDARY =
  'h-11 rounded-full border border-trait bg-transparent px-6 text-[15px] font-medium text-encre hover:bg-gris dark:border-white/15 dark:text-white dark:hover:bg-white/10';

/** Classes des boutons de la variante storefront (couleur du restaurant). */
export const STOREFRONT_CTA_PRIMARY =
  'h-[54px] w-full rounded-full bg-[var(--brand-cta,var(--color-ink))] text-[15.5px] font-semibold text-[var(--brand-cta-fg,#fff)] hover:bg-[var(--brand-cta,var(--color-ink))] hover:opacity-90';
export const STOREFRONT_CTA_SECONDARY =
  'h-12 w-full rounded-full bg-transparent text-[15px] font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-alt)] hover:text-[var(--color-ink)]';
