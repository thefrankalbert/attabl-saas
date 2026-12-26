import type { Metadata } from 'next';
import { createClient } from '@/lib/supabase/server';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { getStorefrontMessages } from '@/i18n/storefront-messages';
import { getTranslatedContent } from '@/lib/utils/translate';
import { NextIntlClientProvider } from 'next-intl';
import { getCachedMenuData, getTableOccupied } from '@/lib/cache';
import { getStorefrontTenant } from '@/lib/billing/storefront-tenant';
import { keepKnownTable, resolveTableParam, scannedTableCookieName } from '@/lib/qr/table-param';
import {
  menusForVenue,
  resolveTableVenueId,
} from '@/components/tenant/client-menu-detail/default-venue';
import { SaveScannedTable } from '@/components/tenant/SaveScannedTable';
import { TableOccupiedNotice } from '@/components/tenant/TableOccupiedNotice';
import { ClosedNowNotice } from '@/components/tenant/ClosedNowNotice';
import { computeOpeningState, localClock } from '@/lib/opening-hours';
import { resolveTenantTimezone } from '@/lib/timezones';
import { TenantLink } from '@/components/tenant/client/StorefrontLink';
import type { MenuItem, Category, Menu, Table } from '@/types/admin.types';
import { HomeHeaderClient } from '@/components/tenant/client/HomeHeaderClient';
import { dedupeCategoriesByName } from '@/lib/utils/dedupe-categories';
import { choisirPlatDuJour } from '@/lib/utils/plat-du-jour';
import { CategoryRail } from '@/components/tenant/client/CategoryTile';
import type { ClientCategory } from '@/components/tenant/client/CategoryTile';
import { HomeItemsSection } from '@/components/tenant/client/HomeItemsSection';
import { HomeHero } from '@/components/tenant/client/HomeHero';
import { HomeAdsStrip, type HomeAd } from '@/components/tenant/client/HomeAdsStrip';
import type { ClientMenuItem } from '@/components/tenant/client/MenuItemCard';
import { SectionHeader } from '@/components/tenant/client/SectionHeader';
import { deriveCategoryIconKey, getCategoryColors } from '@/components/tenant/client/CategoryIcon';
import { Photo } from '@/components/tenant/client/Photo';
import { sanitizeTypography } from '@/lib/utils/sanitize-typography';
import { resolvePageTenantSlug } from '@/lib/auth/page-tenant-slug';
import { storefrontMenuMetadata } from '@/lib/storefront-page-metadata';
import { isIndexableSite, postalAddressLd, siteCanonical } from '@/lib/seo';
import { JsonLd } from '@/components/shared/JsonLd';

export const revalidate = 30;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ site: string }>;
}): Promise<Metadata> {
  const { site } = await params;
  return storefrontMenuMetadata(site, '');
}

function toClientCategory(cat: Category, lang: 'fr' | 'en'): ClientCategory {
  const iconKey = cat.icon ?? deriveCategoryIconKey(cat.name);
  const colors = getCategoryColors(iconKey);
  return {
    id: cat.id,
    // Libelle affiche dans la langue du client (audit du 2026-11-14: le nom
    // anglais saisi par le restaurant etait charge mais jamais affiche).
    label: getTranslatedContent(lang, cat.name, cat.name_en),
    // La section de /menu se retrouve par le nom d'origine, pas par le libelle.
    section: cat.name,
    icon: iconKey,
    bgColor: colors.bg,
    fgColor: colors.fg,
    coverUrl: cat.image_url ?? null,
  };
}

function toClientMenuItem(item: MenuItem, featuredLabel: string): ClientMenuItem {
  const badges: ClientMenuItem['badges'] = [];
  if (item.is_featured) badges.push({ kind: 'popular', label: featuredLabel });
  return {
    id: item.id,
    categoryId: item.category_id,
    name: sanitizeTypography(item.name),
    description: item.description ? sanitizeTypography(item.description) : null,
    price: item.price,
    photoUrl: item.image_url ?? null,
    rating: item.rating ?? null,
    ratingCount: item.rating_count ?? null,
    badges: badges.length > 0 ? badges : undefined,
    isAvailable: item.is_available,
  };
}

export default async function HomePage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ table?: string | string[]; t?: string | string[] }>;
}) {
  const { site } = await params;
  // A table QR without a menu slug points at this root page (buildQRUrl), and
  // codes are already printed that way: honor ?table here exactly like /menu.
  const scannedTable = resolveTableParam(await searchParams);
  const [messages, t, locale] = await Promise.all([
    getStorefrontMessages(),
    getTranslations('homePage'),
    getLocale(),
  ]);
  const lang = locale.startsWith('en') ? 'en' : 'fr';
  const tenantSlug = await resolvePageTenantSlug(site);

  if (!tenantSlug) {
    return notFound();
  }

  const supabase = await createClient();
  const { tenant, access } = await getStorefrontTenant(tenantSlug);

  if (!tenant) {
    return notFound();
  }
  // Vitrine fermee: le layout affiche StorefrontUnavailable, mais cette page
  // est rendue en parallele et son payload partirait quand meme. Aucune
  // lecture de la carte, aucune donnee.
  if (access === 'closed') {
    return null;
  }

  // The cookie is the table remembered by the client (its localStorage is out of
  // the server's reach): an in-app link to "/" drops ?table=, the guest stays seated.
  const rememberedTable = (await cookies()).get(scannedTableCookieName(tenantSlug))?.value;

  const ITEM_SELECT = `
        id, tenant_id, category_id, name, name_en, description, description_en,
        price, prices, image_url, images, is_available, is_featured, is_vegetarian, is_spicy, allergens, calories, rating, rating_count, created_at,
        category:categories(id, name, name_en),
        options:item_options(id, tenant_id, menu_item_id, name_fr, name_en, is_default, display_order, created_at),
        price_variants:item_price_variants(id, tenant_id, menu_item_id, variant_name_fr, variant_name_en, price, prices, display_order:sort_order, created_at),
        modifiers:item_modifiers(id, tenant_id, menu_item_id, name, name_en, price, is_available, display_order, created_at)
      `;
  // categoryIds: only the dishes of those categories (the seated guest's space).
  const fetchItems = (categoryIds: string[] | null) => {
    const featured = supabase
      .from('menu_items')
      .select(ITEM_SELECT)
      .eq('tenant_id', tenant.id)
      .is('deleted_at', null)
      .eq('is_featured', true)
      .eq('is_available', true)
      .order('created_at', { ascending: false })
      .limit(8);
    const recent = supabase
      .from('menu_items')
      .select(ITEM_SELECT)
      .eq('tenant_id', tenant.id)
      .is('deleted_at', null)
      .eq('is_available', true)
      .order('created_at', { ascending: false })
      .limit(6);
    return Promise.all(
      categoryIds
        ? [featured.in('category_id', categoryIds), recent.in('category_id', categoryIds)]
        : [featured, recent],
    );
  };
  // Browsing (no table to read): the dishes load alongside the rest, as before.
  const browsingItems = scannedTable || rememberedTable ? null : fetchItems(null);

  const [categoriesResult, menusResult, tablesResult, seatedZones, adsResult] = await Promise.all([
    supabase
      .from('categories')
      .select(
        'id, tenant_id, menu_id, name, name_en, icon, image_url, display_order, is_active, is_featured_on_home, created_at, preparation_zone',
      )
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .order('display_order', { ascending: true }),

    supabase
      .from('menus')
      .select(
        'id, tenant_id, venue_id, parent_menu_id, name, slug, description, image_url, is_active, display_order',
      )
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .order('display_order', { ascending: true }),

    supabase
      .from('tables')
      .select(
        'id, tenant_id, zone_id, table_number, display_name, capacity, is_active, qr_code_url, created_at',
      )
      .eq('tenant_id', tenant.id)
      .eq('is_active', true),

    // Zones are closed to anon (RLS): read through the per-tenant cached payload
    // /menu already shares (service_role, bound to this restaurant). Only a
    // guest who has a table needs it.
    scannedTable || rememberedTable
      ? getCachedMenuData(tenant.id).then((data) => data.zones)
      : Promise.resolve([]),

    // Bannieres de la page Publicites. La table reste fermee aux clients:
    // la fonction ne rend que les annonces actives d'un restaurant visible.
    supabase.rpc('get_storefront_ads', { p_tenant_id: tenant.id }),
  ]);

  // C-061: an unknown table in the URL is ignored, never remembered.
  const tables = (tablesResult.data || []) as unknown as Table[];
  const initialTable = keepKnownTable(scannedTable, tables);

  // Soft warning when the scanned table already holds an open session, as on /menu.
  const tableOccupied = initialTable ? await getTableOccupied(tenant.id, initialTable) : false;

  // A seated guest sees only the cartes of his table's space (and the shared
  // ones): the same rule as /menu. Cartes, tables and zones are all of THIS
  // restaurant, so a table or space of another one resolves to nothing.
  const allMenus = (menusResult.data || []) as unknown as Menu[];
  const seatedVenueId = resolveTableVenueId({
    menus: allMenus.filter((m) => !m.parent_menu_id),
    zones: seatedZones,
    tables,
    tableNumber: initialTable ?? keepKnownTable(rememberedTable, tables),
  });
  const scopedMenus = seatedVenueId ? menusForVenue(allMenus, seatedVenueId) : allMenus;
  const scopedMenuIds = new Set(scopedMenus.map((m) => m.id));
  const scopedCategories = seatedVenueId
    ? ((categoriesResult.data || []) as unknown as Category[]).filter(
        (c) => c.menu_id && scopedMenuIds.has(c.menu_id),
      )
    : ((categoriesResult.data || []) as unknown as Category[]);

  const [featuredResult, recentResult] = await (browsingItems ??
    fetchItems(seatedVenueId ? scopedCategories.map((c) => c.id) : null));

  const featuredItems = (featuredResult.data || []) as unknown as MenuItem[];
  const recentItems = (recentResult.data || []) as unknown as MenuItem[];
  const menus = scopedMenus.slice(0, 4);
  const ads = (adsResult.data || []) as HomeAd[];

  const clientCategories = dedupeCategoriesByName(scopedCategories)
    .slice(0, 8)
    .map((cat) => toClientCategory(cat, lang));

  const featuredLabel = t('featured');
  const featuredFull = featuredItems.slice(0, 6);
  const recentFull = recentItems.slice(0, 4);
  const featuredClients = featuredFull.map((item) => toClientMenuItem(item, featuredLabel));
  const recentClients = recentFull.map((item) => toClientMenuItem(item, featuredLabel));

  const now = new Date();
  const timeZone = resolveTenantTimezone(tenant);
  const openingState = computeOpeningState(tenant.opening_hours, now, timeZone);

  // Heure DU RESTAURANT: getHours() lisait l'heure UTC du serveur (Vercel).
  const hour = Math.floor(localClock(now, timeZone).minutes / 60);
  const period = hour < 11 ? 'matin' : hour < 17 ? 'midi' : 'soir';

  // Plat du jour: prefer a featured dish, else fall back to the most recent
  // available item so the hero dish card (maquette) always shows. No
  // breakfast outside the morning (defaut 22).
  const heroSource: MenuItem | null = choisirPlatDuJour(
    featuredItems,
    recentItems,
    new Map(scopedCategories.map((c) => [c.id, c.name])),
    period,
  );
  const heroItem: ClientMenuItem | null = heroSource
    ? toClientMenuItem(heroSource, featuredLabel)
    : null;

  const greeting =
    period === 'matin'
      ? t('greetingMatin')
      : period === 'midi'
        ? t('greetingMidi')
        : t('greetingSoir');
  const greetingSub =
    period === 'matin'
      ? t('greetingSubMatin')
      : period === 'midi'
        ? t('greetingSubMidi')
        : t('greetingSubSoir');
  const periodLabel =
    period === 'matin' ? t('periodMatin') : period === 'midi' ? t('periodMidi') : t('periodSoir');

  const currencyCode = tenant.currency ?? 'XAF';
  const currencyUnit = currencyCode === 'XAF' || currencyCode === 'XOF' ? 'FCFA' : currencyCode;

  return (
    <NextIntlClientProvider messages={messages}>
      <SaveScannedTable
        tenantSlug={tenantSlug}
        scannedTable={scannedTable}
        knownTable={initialTable}
      />
      <div className="pb-28">
        {isIndexableSite(tenant.slug) && (
          <JsonLd
            data={{
              '@context': 'https://schema.org',
              // Un hotel reste un Hotel; `Restaurant` garde `hasMenu` valide.
              '@type':
                tenant.establishment_type === 'hotel' ? ['Hotel', 'Restaurant'] : 'Restaurant',
              name: tenant.name,
              url: siteCanonical(tenant.slug),
              hasMenu: siteCanonical(tenant.slug, '/menu'),
              image: tenant.logo_url || undefined,
              telephone: tenant.phone || undefined,
              address: postalAddressLd(tenant),
            }}
          />
        )}
        {/* O13: un titre de page par ecran. Le nom du restaurant est affiche par
            l'en-tete (lien), d'ou un h1 reserve aux lecteurs d'ecran. */}
        <h1 className="sr-only">{tenant.name}</h1>
        <HomeHeaderClient
          site={site}
          tenantName={tenant.name}
          tables={tables}
          popularItems={featuredClients}
          popularFull={featuredFull}
          featuredLabel={featuredLabel}
          currencyCode={currencyCode}
          isOpen={openingState.isOpen}
          restaurantId={tenant.id}
          currency={tenant.currency}
          initialTable={initialTable}
        />

        <TableOccupiedNotice
          occupied={tableOccupied}
          tenantSlug={site}
          tableNumber={initialTable}
          className="mx-4 mt-3 mb-3"
        />

        {/* Bandeaux alignes sur le hero (px-4) et decolles de sa carte (mb-3). */}
        <ClosedNowNotice isOpen={openingState.isOpen} className="mx-4 mt-3 mb-3" />

        <HomeAdsStrip ads={ads} label={t('adsLabel')} openLabel={t('adOpen')} />

        {/* - HERO - */}
        <div className="px-4 pb-6">
          {heroItem && heroSource ? (
            <HomeHero
              item={heroSource}
              name={heroItem.name}
              price={heroItem.price}
              photoUrl={heroItem.photoUrl}
              restaurantId={tenant.id}
              currencyCode={currencyCode}
              currencyUnit={currencyUnit}
            />
          ) : (
            <div
              className="relative h-[232px] overflow-hidden rounded-[var(--radius-card)] bg-[var(--color-ink)] p-[20px]"
              style={{ border: `1px solid var(--color-ink)` }}
            >
              <div
                className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full opacity-20 blur-[20px]"
                style={{ backgroundColor: 'var(--brand-cta)' }}
              />
              <div className="relative">
                <div className="font-mono text-[11px] font-medium uppercase tracking-[0.6px] text-[var(--brand-cta)]">
                  {periodLabel} &middot; {hour}H
                </div>
                <div className="mt-2 text-[26px] font-semibold leading-[1.1] tracking-[-0.04em] text-white">
                  {greeting}.<br />
                  <span className="opacity-55">{greetingSub}</span>
                </div>
                {openingState.isOpen && (
                  <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-3 py-1.5 text-[12px] font-medium text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-cta)]" />
                    {t('cuisineOuverte')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* - CATEGORIES - */}
        {clientCategories.length > 0 && (
          <section>
            <SectionHeader
              title={t('categories')}
              slug={site}
              seeAllPath="/menu"
              seeAllLabel={t('seeAll')}
            />
            <CategoryRail
              illustrations={tenant.category_illustrations !== false}
              categories={clientCategories}
              slug={site}
            />
          </section>
        )}

        {/* - NOS CARTES - */}
        {menus.length > 0 && (
          <section>
            <SectionHeader title={t('nosCartes')} subtitle={t('nosCartesSubtitle')} />
            <div className="grid grid-cols-2 gap-2.5 px-4">
              {menus.map((menu) => (
                <TenantLink
                  key={menu.id}
                  slug={site}
                  path={`/menu?menu=${menu.slug}`}
                  className="relative h-[116px] overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-divider)]"
                >
                  <div className="absolute inset-0">
                    <Photo
                      src={menu.image_url ?? null}
                      alt={menu.name}
                      kind="food"
                      fill
                      sizes="50vw"
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-transparent from-[30%] to-black/78" />
                  </div>
                  <div className="absolute bottom-2.5 left-3 right-3 text-white">
                    {menu.image_url && menu.description && (
                      <div className="font-mono text-[10px] font-medium uppercase tracking-[0.5px] text-white/75">
                        {menu.description}
                      </div>
                    )}
                    <div className="mt-0.5 text-[14px] font-semibold leading-snug tracking-[-0.02em]">
                      {menu.name}
                    </div>
                  </div>
                </TenantLink>
              ))}
            </div>
          </section>
        )}

        {/* - COUPS DE COEUR DU CHEF - */}
        {featuredClients.length > 0 && (
          <section>
            <SectionHeader
              title={t('coupsDeCoeur')}
              subtitle={t('coupsDeCoeurSubtitle')}
              slug={site}
              seeAllPath="/menu"
              seeAllLabel={t('seeAll')}
            />
            <HomeItemsSection
              display={featuredClients}
              full={featuredFull}
              variant="featured"
              containerClassName="flex gap-3.5 overflow-x-auto px-4 pb-2 scrollbar-none"
              restaurantId={tenant.id}
              currency={tenant.currency}
              currencyCode={currencyCode}
            />
          </section>
        )}

        {/* - NOUVEAUTES - */}
        {recentClients.length > 0 && (
          <section>
            <SectionHeader title={t('nouveautes')} subtitle={t('nouveautesSubtitle')} />
            <HomeItemsSection
              display={recentClients}
              full={recentFull}
              variant="list"
              containerClassName="px-4"
              restaurantId={tenant.id}
              currency={tenant.currency}
              currencyCode={currencyCode}
            />
          </section>
        )}
      </div>
    </NextIntlClientProvider>
  );
}
