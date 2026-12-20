'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { MenuRestaurantIcon } from '@hugeicons/core-free-icons';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Iphone } from '@/components/ui/iphone';
import { TenantProvider } from '@/contexts/TenantContext';
import { CartProvider } from '@/contexts/CartContext';
import { CurrencyProvider } from '@/contexts/CurrencyContext';
import { DEFAULT_FONT } from '@/lib/config/fonts';
import { storefrontBrandStyle } from '@/lib/utils/storefront-brand';
import { sanitizeTypography } from '@/lib/utils/sanitize-typography';
import { StorefrontPreviewContext } from '@/components/tenant/client/StorefrontLink';
import { ClientBottomNav } from '@/components/tenant/client/BottomNav';
import { ClientFloatingCart } from '@/components/tenant/client/FloatingCart';
import { HomeHeaderClient } from '@/components/tenant/client/HomeHeaderClient';
import { HomeHero } from '@/components/tenant/client/HomeHero';
import { HomeItemsSection } from '@/components/tenant/client/HomeItemsSection';
import { SectionHeader } from '@/components/tenant/client/SectionHeader';
import { CategoryTile, type ClientCategory } from '@/components/tenant/client/CategoryTile';
import { deriveCategoryIconKey, getCategoryColors } from '@/components/tenant/client/CategoryIcon';
import type { ClientMenuItem } from '@/components/tenant/client/MenuItemCard';
import type { OnboardingData } from '../types';
import type { CurrencyCode, MenuItem, Tenant } from '@/types/admin.types';

const SLUG = 'apercu-onboarding';
const LOGICAL_WIDTH = 390;
const LOGICAL_HEIGHT = 844;
const SAFE_TOP = 59;
const SAFE_BOTTOM = 34;
const FONT_FAMILY = `var(${DEFAULT_FONT.cssVariable}), 'Inter', -apple-system, BlinkMacSystemFont, sans-serif`;

interface StorefrontPhoneProps {
  data: OnboardingData;
  className?: string;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Local images and our own Supabase Storage uploads (logo, dish photos): next/image rejects
// any other remote host, and blob/object URLs would never load there.
const STORAGE_PREFIX = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`
  : null;
const localPhoto = (url?: string) =>
  url && (url.startsWith('/') || (STORAGE_PREFIX && url.startsWith(STORAGE_PREFIX)))
    ? url
    : undefined;

/** The real storefront home screen, fed by onboarding data, inside the iPhone frame. */
export function StorefrontPhone({ data, className }: StorefrontPhoneProps) {
  const t = useTranslations('homePage');
  const to = useTranslations('onboarding');
  const screenRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const el = screenRef.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / LOGICAL_WIDTH);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const currency = (data.currency || 'XAF') as CurrencyCode;
  const currencyUnit = currency === 'XAF' || currency === 'XOF' ? 'FCFA' : currency;
  const tenantName = data.tenantName || 'Restaurant';
  const featuredLabel = t('featured');

  const { categories, full, clients } = useMemo(() => {
    const cats = new Map<string, ClientCategory>();
    const fullItems: MenuItem[] = [];
    const clientItems: ClientMenuItem[] = [];
    data.menuItems.forEach((it, i) => {
      const catId = `cat-${slugify(it.category) || 'autres'}`;
      if (!cats.has(catId)) {
        const icon = deriveCategoryIconKey(it.category);
        const colors = getCategoryColors(icon);
        cats.set(catId, {
          id: catId,
          label: it.category,
          section: it.category,
          icon,
          bgColor: colors.bg,
          fgColor: colors.fg,
          coverUrl: null,
        });
      }
      const featured = i < 6;
      const img = localPhoto(it.imageUrl);
      fullItems.push({
        id: `item-${i}`,
        tenant_id: SLUG,
        name: it.name,
        price: it.price,
        image_url: img,
        is_available: true,
        is_featured: featured,
        category_id: catId,
        created_at: '',
        options: [],
        price_variants: [],
        modifiers: [],
      });
      clientItems.push({
        id: `item-${i}`,
        categoryId: catId,
        name: sanitizeTypography(it.name),
        description: null,
        price: it.price,
        photoUrl: img ?? null,
        rating: null,
        ratingCount: null,
        badges: featured ? [{ kind: 'popular', label: featuredLabel }] : undefined,
        isAvailable: true,
      });
    });
    return { categories: [...cats.values()].slice(0, 8), full: fullItems, clients: clientItems };
  }, [data.menuItems, featuredLabel]);

  const tenant = useMemo<Tenant>(
    () => ({
      id: SLUG,
      name: tenantName,
      slug: SLUG,
      logo_url: data.logoUrl || undefined,
      primary_color: data.primaryColor,
      is_active: true,
      created_at: '',
      currency,
      supported_currencies: [currency],
      description: data.description,
    }),
    [tenantName, data.logoUrl, data.primaryColor, data.description, currency],
  );

  const featuredFull = full.slice(0, 6);
  const featuredClients = clients.slice(0, 6);
  const recentFull = full.slice(0, 4);
  const recentClients = clients.slice(0, 4);
  const hero = full[0] ? clients[0] : null;

  return (
    <Iphone className={className}>
      <div ref={screenRef} className="relative size-full overflow-hidden">
        <div
          style={{
            width: LOGICAL_WIDTH,
            height: LOGICAL_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            visibility: scale ? 'visible' : 'hidden',
            // iPhone 15 safe areas (pt): status bar with Dynamic Island on top, home indicator below.
            paddingTop: SAFE_TOP,
            paddingBottom: SAFE_BOTTOM,
            boxSizing: 'border-box',
            background: '#fff',
          }}
        >
          <StorefrontPreviewContext.Provider value>
            <TenantProvider
              slug={SLUG}
              tenantId={SLUG}
              tenant={tenant}
              orderingPaused={false}
              tipsEnabled={false}
            >
              <CartProvider>
                <CurrencyProvider tenantCurrency={currency} supportedCurrencies={[currency]}>
                  <div
                    // Memes reglages que la coque iOS de la vitrine: sans eux la barre
                    // d'onglets n'a ni hauteur ni marges.
                    data-platform="ios"
                    className="tenant-client group/app flex h-full flex-col overflow-hidden bg-white antialiased [--app-tabbar-h:49px]"
                    style={{
                      fontFamily: FONT_FAMILY,
                      transform: 'translateZ(0)',
                      ...storefrontBrandStyle(data.primaryColor),
                    }}
                  >
                    <div className="relative flex-1 overflow-hidden">
                      <div>
                        <HomeHeaderClient
                          site={SLUG}
                          tenantName={tenantName}
                          popularItems={featuredClients}
                          popularFull={featuredFull}
                          featuredLabel={featuredLabel}
                          currencyCode={currency}
                          restaurantId={SLUG}
                          currency={currency}
                        />

                        {hero && full[0] && (
                          <div className="px-4 pb-6">
                            <HomeHero
                              item={full[0]}
                              name={hero.name}
                              price={hero.price}
                              photoUrl={hero.photoUrl}
                              restaurantId={SLUG}
                              currencyCode={currency}
                              currencyUnit={currencyUnit}
                            />
                          </div>
                        )}

                        {categories.length === 0 && (
                          <Empty className="mx-4 mt-6 border">
                            <EmptyHeader>
                              <EmptyMedia variant="icon">
                                <HugeiconsIcon icon={MenuRestaurantIcon} size={16} />
                              </EmptyMedia>
                              <EmptyTitle>{to('previewEmptyTitle')}</EmptyTitle>
                              <EmptyDescription>{to('previewEmptyDesc')}</EmptyDescription>
                            </EmptyHeader>
                          </Empty>
                        )}

                        {categories.length > 0 && (
                          <section>
                            <SectionHeader
                              title={t('categories')}
                              seeAllHref={`/sites/${SLUG}/menu`}
                              seeAllLabel={t('seeAll')}
                            />
                            <div className="grid grid-cols-3 gap-2.5 px-4 min-[380px]:grid-cols-4">
                              {categories.map((cat) => (
                                <CategoryTile
                                  key={cat.id}
                                  category={cat}
                                  href={`/sites/${SLUG}/menu?section=${encodeURIComponent(cat.section)}`}
                                />
                              ))}
                            </div>
                          </section>
                        )}

                        {featuredClients.length > 0 && (
                          <section>
                            <SectionHeader
                              title={t('coupsDeCoeur')}
                              subtitle={t('coupsDeCoeurSubtitle')}
                              seeAllHref={`/sites/${SLUG}/menu`}
                              seeAllLabel={t('seeAll')}
                            />
                            <HomeItemsSection
                              display={featuredClients}
                              full={featuredFull}
                              variant="featured"
                              containerClassName="flex gap-3.5 overflow-x-auto px-4 pb-2 scrollbar-none"
                              restaurantId={SLUG}
                              currency={currency}
                              currencyCode={currency}
                            />
                          </section>
                        )}

                        {recentClients.length > 0 && (
                          <section>
                            <SectionHeader
                              title={t('nouveautes')}
                              subtitle={t('nouveautesSubtitle')}
                            />
                            <HomeItemsSection
                              display={recentClients}
                              full={recentFull}
                              variant="list"
                              containerClassName="px-4"
                              restaurantId={SLUG}
                              currency={currency}
                              currencyCode={currency}
                            />
                          </section>
                        )}
                      </div>
                      {/* L'apercu ne defile pas: fondu pour ne pas trancher une carte net. */}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-24 bg-gradient-to-t from-white to-transparent" />
                    </div>
                    <ClientFloatingCart slug={SLUG} />
                    <ClientBottomNav slug={SLUG} />
                  </div>
                </CurrencyProvider>
              </CartProvider>
            </TenantProvider>
          </StorefrontPreviewContext.Provider>
        </div>
      </div>
    </Iphone>
  );
}
