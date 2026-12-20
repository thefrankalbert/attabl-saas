'use client';

import Link from './StorefrontLink';
import { usePathname } from 'next/navigation';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import {
  Home01Icon,
  Restaurant01Icon,
  ShoppingBag01Icon,
  Clock01Icon,
  User02Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useCartData } from '@/contexts/CartContext';
import { useTenant } from '@/contexts/TenantContext';
import { formatCartCount } from '@/lib/utils/cart-display';
import { useRipple } from '@/hooks/useRipple';

type TabKey = 'home' | 'menu' | 'cart' | 'orders' | 'account';

interface TabDef {
  key: TabKey;
  href: (slug: string) => string;
  icon: IconSvgElement;
  match: (path: string) => boolean;
  badge?: boolean;
}

const TAB_DEFS: TabDef[] = [
  {
    key: 'home',
    href: (s) => `/sites/${s}`,
    icon: Home01Icon,
    // `/` sur l'hote du restaurant, `/sites/<slug>` sur le domaine principal.
    match: (p) => p === '/' || /^\/sites\/[^/]+\/?$/.test(p),
  },
  {
    key: 'menu',
    href: (s) => `/sites/${s}/menu`,
    icon: Restaurant01Icon,
    match: (p) => p.includes('/menu') || p.includes('/categories'),
  },
  {
    key: 'cart',
    href: (s) => `/sites/${s}/cart`,
    icon: ShoppingBag01Icon,
    match: (p) => p.includes('/cart') || p.includes('/panier'),
    badge: true,
  },
  {
    key: 'orders',
    href: (s) => `/sites/${s}/orders`,
    icon: Clock01Icon,
    match: (p) => p.includes('/orders') || p.includes('/commandes'),
  },
  {
    key: 'account',
    href: (s) => `/sites/${s}/settings`,
    icon: User02Icon,
    match: (p) => p.includes('/settings') || p.includes('/compte'),
  },
];

/**
 * Barre d'onglets. La hauteur (`--app-tabbar-h`) et le style par plateforme
 * viennent de `data-platform` sur le conteneur: iOS 49 px, Android 80 px avec
 * pilule d'indicateur et onde, ordinateur 64 px. Aucun flash: tout est en CSS.
 */
export function ClientBottomNav({ slug }: { slug: string }) {
  const path = usePathname() ?? '';
  const { totalItems } = useCartData();
  // Commandes en pause (fin d'essai): pas de pastille qui pousse au panier.
  const { orderingPaused } = useTenant();
  const t = useTranslations('bottomNav');
  const ripple = useRipple();

  // Splash is a full-screen pre-entry experience - no tab bar.
  if (path.endsWith('/welcome')) return null;

  return (
    <nav
      aria-label={t('navLabel')}
      className="relative z-30 border-t border-[var(--color-divider)] bg-white"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div
        className="grid h-[var(--app-tabbar-h)] grid-cols-5"
        style={{
          paddingInline: 'max(0px, env(safe-area-inset-left), env(safe-area-inset-right))',
        }}
      >
        {TAB_DEFS.map((tab) => {
          const active = tab.match(path);
          const href = tab.href(slug);
          return (
            <Link
              key={tab.key}
              href={href}
              onPointerDown={ripple}
              onClick={(e) => {
                // Onglet deja a sa racine: remonter en haut au lieu de relancer la navigation.
                const current = path.replace(/(.)\/$/, '$1');
                if (current === href || current === (href.replace(/^\/sites\/[^/]+/, '') || '/')) {
                  e.preventDefault();
                  document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="relative flex flex-col items-center justify-center gap-0.5 overflow-hidden transition-opacity [-webkit-tap-highlight-color:transparent] group-data-[platform=ios]/app:active:opacity-60"
              aria-current={active ? 'page' : undefined}
              data-active={active}
              data-nav-dir="tab"
            >
              <span
                className={`relative flex items-center justify-center rounded-full group-data-[platform=android]/app:h-8 group-data-[platform=android]/app:w-16 ${
                  active
                    ? 'text-[var(--brand-accent)] group-data-[platform=android]/app:bg-[color-mix(in_srgb,var(--brand-accent)_14%,transparent)]'
                    : 'text-[var(--color-ink-muted)]'
                }`}
              >
                <HugeiconsIcon
                  icon={tab.icon}
                  size={25}
                  strokeWidth={active ? 2 : 1.5}
                  className="group-data-[platform=android]/app:size-6"
                />
                {tab.badge && totalItems > 0 && !orderingPaused && (
                  <span className="absolute -right-2 -top-1.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-white bg-[var(--brand-cta)] px-1 text-[10px] font-bold tabular-nums text-[var(--brand-cta-fg)] group-data-[platform=android]/app:right-3 group-data-[platform=android]/app:top-0">
                    {formatCartCount(totalItems)}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] tracking-[-0.1px] group-data-[platform=android]/app:text-xs group-data-[platform=android]/app:tracking-normal ${active ? 'font-semibold text-[var(--brand-accent)]' : 'font-medium text-[var(--color-ink-muted)]'}`}
              >
                {t(tab.key)}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
