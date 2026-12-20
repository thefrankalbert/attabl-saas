'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon, ArrowLeft02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { useRipple } from '@/hooks/useRipple';
import { useStorefrontHref } from '@/lib/storefront-href';
import { useAppShell } from './app-shell-context';

interface AppNavBarProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Page ou aller quand l'app s'est ouverte directement sur cet ecran. */
  fallbackHref: string;
  /** Depuis un Server Component: avec le slug, fallbackHref est un chemin de la vitrine ('/orders', '' pour l'accueil). */
  fallbackSlug?: string;
  /** Remplace le retour par defaut (retour dans l'app ou repli). */
  onBack?: () => void;
  trailing?: ReactNode;
}

/**
 * Barre d'un ecran pousse. iOS: chevron seul a gauche, titre centre (44 px).
 * Android: fleche dans une cible ronde de 48 px, titre a gauche (64 px).
 */
export function AppNavBar({
  title,
  subtitle,
  fallbackHref,
  fallbackSlug,
  onBack,
  trailing,
}: AppNavBarProps) {
  const t = useTranslations('appShell');
  const { platform, goBack } = useAppShell();
  const ripple = useRipple();
  const storefront = useStorefrontHref(fallbackSlug ?? '');
  const back = onBack ?? (() => goBack(fallbackSlug ? storefront(fallbackHref) : fallbackHref));
  const inline = {
    paddingInline: 'max(16px, env(safe-area-inset-left), env(safe-area-inset-right))',
  };

  if (platform === 'android') {
    return (
      <div className="sticky top-0 z-40 border-b border-[var(--color-divider)] bg-white">
        <div className="mx-auto flex h-16 max-w-lg items-center gap-1" style={inline}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={back}
            onPointerDown={ripple}
            aria-label={t('back')}
            className="relative -ml-3 h-12 w-12 shrink-0 overflow-hidden rounded-full text-[var(--color-ink)] [-webkit-tap-highlight-color:transparent]"
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} size={24} strokeWidth={1.5} />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[22px] font-normal leading-7 text-[var(--color-ink)]">
              {title}
            </h1>
            {subtitle && (
              <div className="truncate text-[12px] text-[var(--color-ink-muted)]">{subtitle}</div>
            )}
          </div>
          {trailing}
        </div>
      </div>
    );
  }

  return (
    <div className="sticky top-0 z-40 border-b border-[var(--color-divider)] bg-white">
      <div
        className="mx-auto grid h-11 max-w-lg grid-cols-[1fr_auto_1fr] items-center"
        style={inline}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={back}
          aria-label={t('back')}
          className="-ml-3 h-11 w-11 justify-self-start text-[var(--brand-accent)] [-webkit-tap-highlight-color:transparent] hover:bg-transparent active:opacity-60"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={24} strokeWidth={1.5} />
        </Button>
        <div className="min-w-0 max-w-[55vw] text-center">
          <h1 className="truncate text-[17px] font-semibold leading-[1.15] text-[var(--color-ink)]">
            {title}
          </h1>
          {subtitle && (
            <div className="truncate text-[11px] leading-tight text-[var(--color-ink-muted)]">
              {subtitle}
            </div>
          )}
        </div>
        <div className="flex justify-end justify-self-end">{trailing}</div>
      </div>
    </div>
  );
}
