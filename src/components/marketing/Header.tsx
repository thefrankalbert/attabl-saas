'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  Menu01Icon,
  Restaurant01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { LocaleToggle } from './LocaleToggle';
import { useInApp } from '@/lib/in-app';
import { HIT_AREA_ICON } from '@/lib/ui/hit-area';

const NAV_LINK =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-2 text-[15px] lg:max-xl:px-2 font-normal text-encre transition-opacity hover:opacity-70 dark:text-white';
const PANEL_BASE =
  'invisible absolute inset-x-0 top-full z-50 -translate-y-2.5 border-b border-trait bg-white text-encre opacity-0 shadow-[0_26px_44px_-30px_rgba(9,9,11,0.22)] transition-[opacity,transform,visibility] duration-200 motion-reduce:transition-none dark:bg-encre dark:text-white';
const PANEL_OPEN = 'visible translate-y-0 opacity-100';
const MEGA_BIG =
  'text-[30px] font-semibold tracking-[-0.025em] transition-colors group-hover/panel:text-encre/35 hover:!text-encre dark:group-hover/panel:text-white/35 dark:hover:!text-white';
const CTA_PRIMARY =
  'inline-flex h-10 items-center rounded-full bg-encre px-5 text-[15px] font-medium text-white hover:bg-black dark:bg-white dark:text-encre dark:hover:bg-white/90';
// Intention de survol : delai avant de fermer ou de basculer vers un autre
// menu, pour descendre en diagonale vers les liens du panneau sans le perdre.
const HOVER_GRACE_MS = 180;
// Sur l'accueil, l'en-tete est transparent tant que l'image du hero est derriere
// lui : au-dela de 28 px elle a quitte la bande de l'en-tete (home-motion.css).
const OVER_HERO_MAX_SCROLL = 28;
function subscribeScroll(onChange: () => void): () => void {
  window.addEventListener('scroll', onChange, { passive: true });
  return () => window.removeEventListener('scroll', onChange);
}
const isAtTop = (): boolean => window.scrollY < OVER_HERO_MAX_SCROLL;
const isAtTopServer = (): boolean => true;

function Brand() {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        data-brand-mark
        className="inline-flex size-[30px] items-center justify-center rounded-[8px] bg-encre text-white dark:bg-white dark:text-encre"
      >
        <HugeiconsIcon
          icon={Restaurant01Icon}
          size={17}
          strokeWidth={1.5}
          className="size-[17px]"
          aria-hidden="true"
        />
      </span>
      <span className="text-[20px] font-semibold tracking-[-0.03em]">Attabl</span>
    </span>
  );
}

export default function Header() {
  const t = useTranslations('marketing.header');
  const loginHref = useInApp() ? '/login?source=app' : '/login';
  const [open, setOpen] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const graceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const solId = useId();
  const featId = useId();
  const searchId = useId();
  const atTop = useSyncExternalStore(subscribeScroll, isAtTop, isAtTopServer);
  const overHero = usePathname() === '/' && atTop && !open;

  const clearGrace = () => {
    if (graceTimer.current) {
      clearTimeout(graceTimer.current);
      graceTimer.current = null;
    }
  };
  const afterGrace = (fn: () => void) => {
    clearGrace();
    graceTimer.current = setTimeout(fn, HOVER_GRACE_MS);
  };

  // Minuterie de survol nettoyee au demontage.
  useEffect(() => clearGrace, []);

  // Close open menu on Escape (focus back to its button) or outside click.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const button = rootRef.current?.querySelector<HTMLElement>(`[data-menu-btn="${open}"]`);
      clearGrace();
      setOpen(null);
      button?.focus();
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-nav-root]')) setOpen(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  // Search panel: focus the field once it is shown. Le panneau reste en
  // visibility: hidden au tout debut de sa transition et le navigateur refuse
  // alors le focus : on reessaie a chaque image (30 au plus).
  useEffect(() => {
    if (open !== 'search') return;
    let frame = 0;
    let tries = 0;
    const tryFocus = () => {
      const input = document.getElementById(searchId)?.querySelector('input');
      input?.focus();
      if (document.activeElement !== input && tries++ < 30) {
        frame = requestAnimationFrame(tryFocus);
      }
    };
    frame = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(frame);
  }, [open, searchId]);

  const hoverProps = (key: string) => ({
    onMouseEnter: () => {
      if (open && open !== key) {
        afterGrace(() => setOpen(key));
      } else {
        clearGrace();
        setOpen(key);
      }
    },
    onMouseLeave: () => {
      if (open === key) afterGrace(() => setOpen(null));
    },
  });

  const toggle = (key: string) => {
    clearGrace();
    setOpen(open === key ? null : key);
  };

  const solutions = [
    { label: t('segments.restaurants.label'), href: '/solutions#ind-restaurant' },
    { label: t('segments.hotels.label'), href: '/solutions#ind-hotel' },
    { label: t('segments.quickService.label'), href: '/solutions#ind-qsr' },
    { label: t('segments.barsCafes.label'), href: '/solutions#ind-bar' },
  ];
  const fcat = [
    { k: 'menu', href: '/features#fcat-menu' },
    { k: 'checkout', href: '/features#fcat-caisse' },
    { k: 'kitchen', href: '/features#fcat-cuisine' },
    { k: 'stock', href: '/features#fcat-stock' },
    { k: 'reports', href: '/features#fcat-rapports' },
    { k: 'team', href: '/features#fcat-equipe' },
  ];

  const trigger = (key: string, id: string, label: string) => (
    <Button
      type="button"
      variant="ghost"
      data-menu-btn={key}
      data-nav-texte
      aria-haspopup="true"
      aria-expanded={open === key}
      aria-controls={id}
      onClick={() => toggle(key)}
      className={cn(
        NAV_LINK,
        'h-auto bg-transparent hover:bg-transparent hover:text-encre dark:hover:bg-transparent dark:hover:text-white dark:focus-visible:ring-white/60 [&_svg]:size-[11px]',
      )}
    >
      {label}
      <HugeiconsIcon
        icon={ArrowDown01Icon}
        size={11}
        strokeWidth={1.5}
        className={cn(
          'size-[11px] transition-transform duration-200 motion-reduce:transition-none',
          open === key && 'rotate-180',
        )}
        aria-hidden="true"
      />
    </Button>
  );

  return (
    <header
      ref={rootRef}
      data-nav-root
      data-sur-hero={overHero || undefined}
      className="sticky top-0 z-50 border-b border-trait bg-white text-encre dark:bg-encre dark:text-white"
    >
      {/* Frosted overlay dimming the page behind an open mega-menu */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none fixed inset-x-0 bottom-0 top-16 z-40 bg-white/55 opacity-0 backdrop-blur-[7px] transition-opacity duration-200 motion-reduce:transition-none dark:bg-encre/55',
          open && 'opacity-100',
        )}
      />
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-6 px-5 lg:px-8 lg:max-xl:gap-3 lg:max-xl:px-5">
        <Link href="/" className="inline-flex shrink-0 items-center">
          <Brand />
        </Link>

        {/* Center nav (desktop) */}
        <nav className="hidden items-center gap-0.5 lg:flex">
          {/* Solutions */}
          <div className="static" {...hoverProps('sol')}>
            {trigger('sol', solId, t('solutions'))}
            <div
              id={solId}
              role="menu"
              data-menu-panel="sol"
              className={cn(PANEL_BASE, open === 'sol' && PANEL_OPEN)}
            >
              <div className="group/panel mx-auto flex max-w-[1376px] flex-col gap-0.5 px-8 py-11">
                {solutions.map((s) => (
                  <Link key={s.href} role="menuitem" href={s.href} className={MEGA_BIG}>
                    {s.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Fonctionnalites */}
          <div className="static" {...hoverProps('feat')}>
            {trigger('feat', featId, t('features'))}
            <div
              id={featId}
              role="menu"
              data-menu-panel="feat"
              className={cn(PANEL_BASE, open === 'feat' && PANEL_OPEN)}
            >
              <div className="group/panel mx-auto grid max-w-[1376px] grid-cols-1 gap-x-12 gap-y-1 px-8 py-11 sm:grid-cols-2">
                {fcat.map((f) => (
                  <Link key={f.k} role="menuitem" href={f.href} className={MEGA_BIG}>
                    {t(`fcat.${f.k}`)}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <Link href="/pricing" data-nav-texte className={NAV_LINK}>
            {t('pricing')}
          </Link>

          <Link href="/nouveautes" data-nav-texte className={NAV_LINK}>
            {t('news')}
          </Link>

          <Link href="/blog" data-nav-texte className={NAV_LINK}>
            {t('blog')}
          </Link>
        </nav>

        {/* Right actions */}
        <div className="ml-auto flex items-center gap-1 sm:gap-2 lg:max-xl:gap-0.5">
          <Link href="/support" data-nav-texte className={cn(NAV_LINK, 'hidden lg:inline-flex')}>
            {t('support')}
          </Link>
          <Link href={loginHref} data-nav-texte className={cn(NAV_LINK, 'hidden lg:inline-flex')}>
            {t('login')}
          </Link>

          {/* Recherche. PAS de survol ici, contrairement aux menus
              voisins: ce panneau s'ouvre au CLIC, et son champ de saisie
              s'affiche dans une barre pleine largeur SOUS l'en-tete. Le bloc
              qui porterait l'événement, lui, ne fait que la taille de l'icone.
              La souris qui descend vers le champ traverse forcement l'en-tete,
              donc elle "sort" du bloc et tout se refermait avant qu'on puisse
              taper. Mesure du 2026-11-06: ferme 40px apres l'icone, bien avant
              d'atteindre le champ.

              La fermeture reste assuree par le code plus haut dans ce fichier:
              touche Echap, clic en dehors de l'en-tete, ou second clic sur
              l'icone. */}
          <div className="static hidden lg:block">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-menu-btn="search"
              aria-haspopup="true"
              aria-expanded={open === 'search'}
              aria-controls={searchId}
              aria-label={t('searchLabel')}
              onClick={() => toggle('search')}
              className="size-10 rounded-full text-encre hover:bg-gris dark:text-white dark:hover:bg-gris [&_svg]:size-[18px]"
            >
              <HugeiconsIcon
                icon={Search01Icon}
                size={18}
                strokeWidth={1.5}
                className="size-[18px]"
                aria-hidden="true"
              />
            </Button>
            <div
              id={searchId}
              data-menu-panel="search"
              className={cn(PANEL_BASE, open === 'search' && PANEL_OPEN)}
            >
              <form action="/recherche" className="mx-auto max-w-[1376px] px-8 py-11">
                <div className="relative">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    size={30}
                    strokeWidth={1.5}
                    className="pointer-events-none absolute left-0 top-2.5 size-[30px] text-encre/40 dark:text-white/40"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    name="q"
                    placeholder={t('searchPlaceholder')}
                    aria-label={t('searchLabel')}
                    className="h-auto rounded-none border-0 border-b-2 border-trait bg-transparent px-0 pb-4 pl-[46px] pt-1.5 text-[30px] font-medium tracking-[-0.02em] text-encre shadow-none placeholder:text-encre/35 focus-visible:border-encre focus-visible:ring-0 md:text-[30px] dark:bg-transparent dark:text-white dark:placeholder:text-white/35 dark:focus-visible:border-white"
                  />
                </div>
              </form>
            </div>
          </div>

          <Link href="/signup" data-nav-cta className={cn(CTA_PRIMARY, 'hidden lg:inline-flex')}>
            {t('getStarted')}
          </Link>
          <LocaleToggle className="h-10 rounded-full border-0 bg-transparent px-3 font-mono text-[13px] font-normal text-encre hover:bg-gris hover:text-encre dark:text-white dark:hover:bg-gris dark:hover:text-white" />

          {/* Mobile menu */}
          <Sheet>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('openMenu')}
                className={cn(
                  HIT_AREA_ICON,
                  'size-10 rounded-full border border-trait bg-transparent text-encre hover:bg-gris lg:hidden dark:text-white dark:hover:bg-gris [&_svg]:size-[18px]',
                )}
              >
                <HugeiconsIcon
                  icon={Menu01Icon}
                  size={18}
                  strokeWidth={1.5}
                  className="size-[18px]"
                  aria-hidden="true"
                />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              // Focus sur le premier lien a l'ouverture (Radix viserait sinon le
              // premier element focusable du panneau).
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).querySelector<HTMLElement>('nav a')?.focus();
              }}
              className="w-full max-w-sm border-trait bg-white p-0 text-encre dark:bg-encre dark:text-white"
            >
              <SheetHeader className="flex h-16 justify-center border-b border-trait px-5 text-left">
                <SheetTitle className="text-[20px] font-semibold tracking-[-0.03em]">
                  Attabl
                </SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col px-4 py-4">
                {[
                  { label: t('solutions'), href: '/solutions' },
                  { label: t('features'), href: '/features' },
                  { label: t('pricing'), href: '/pricing' },
                  { label: t('news'), href: '/nouveautes' },
                  { label: t('blog'), href: '/blog' },
                  { label: t('support'), href: '/support' },
                  { label: t('searchLabel'), href: '/recherche' },
                  { label: t('login'), href: loginHref },
                ].map((l) => (
                  <SheetClose asChild key={`${l.label}-${l.href}`}>
                    <Link
                      href={l.href}
                      className="border-b border-trait px-2 py-3 text-[15px] font-medium"
                    >
                      {l.label}
                    </Link>
                  </SheetClose>
                ))}
                <SheetClose asChild>
                  <Link
                    href="/signup"
                    className="mt-4 rounded-full bg-encre px-4 py-3 text-center text-[15px] font-semibold text-white dark:bg-white dark:text-encre"
                  >
                    {t('getStartedFree')}
                  </Link>
                </SheetClose>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
