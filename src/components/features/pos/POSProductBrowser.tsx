'use client';

import { useTranslations } from 'next-intl';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Image from 'next/image';
import { HugeiconsIcon } from '@hugeicons/react';
import { Restaurant01Icon, SearchRemoveIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { formatCurrency } from '@/lib/utils/currency';
import type { MenuItem, Category, CurrencyCode } from '@/types/admin.types';
import type { CartItem } from '@/hooks/usePOSData';
import POSItemCustomizer from './POSItemCustomizer';
import { POSProductFilters } from './POSProductFilters';

interface POSProductBrowserProps {
  items: MenuItem[];
  categories: Category[];
  cart: CartItem[];
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  onAddToCart: (
    item: MenuItem,
    modifiers?: Array<{ name: string; price: number }>,
    variant?: { name: string; price: number },
  ) => void;
  currency: CurrencyCode;
}

const SCROLL_ANIMATION_MS = 800;
/** Part haute de la liste (en %) ou une section devient la categorie active. */
const ACTIVE_BAND_RATIO = 0.3;

/** Vrai quand la liste est defilee jusqu'en bas (tolerance de 2 px pour les ecrans a fraction de pixel). */
function isScrolledToBottom(el: HTMLElement) {
  return el.scrollTop > 0 && el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
}

export default function POSProductBrowser({
  items,
  categories,
  cart,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  onAddToCart,
  currency,
}: POSProductBrowserProps) {
  const t = useTranslations('pos');
  const tc = useTranslations('common');

  // Pre-computed cart quantity map for O(1) lookups in the render loop
  const cartQuantityMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cart) {
      map.set(c.id, (map.get(c.id) || 0) + c.quantity);
    }
    return map;
  }, [cart]);

  // --- Item customizer state -----------------------------
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);

  const handleItemClick = useCallback(
    (item: MenuItem) => {
      const hasVariants = item.price_variants && item.price_variants.length > 0;
      const hasModifiers = item.modifiers && item.modifiers.length > 0;
      if (hasVariants || hasModifiers) {
        setCustomizingItem(item);
      } else {
        onAddToCart(item);
      }
    },
    [onAddToCart],
  );

  const handleCustomizerAdd = useCallback(
    (
      item: MenuItem,
      modifiers: Array<{ name: string; price: number }>,
      variant?: { name: string; price: number },
    ) => {
      onAddToCart(item, modifiers.length > 0 ? modifiers : undefined, variant);
      setCustomizingItem(null);
    },
    [onAddToCart],
  );

  // Refs for scroll synchronization
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pillRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pillBarRef = useRef<HTMLDivElement>(null);
  const isScrollingFromClick = useRef(false);
  // Apres un clic sur une pastille, la categorie cliquee reste active meme si le defilement
  // finit tout en bas, jusqu'au prochain defilement de l'utilisateur (molette, doigt, barre).
  const clickLock = useRef(false);

  // Extract translated label outside memo to avoid unstable tc reference in deps
  const otherLabel = tc('other');

  // Group items by category, preserving category order
  const groupedItems = useMemo(() => {
    const groups: Array<{ category: Category; items: MenuItem[] }> = [];
    const categoryIds = new Set(categories.map((c) => c.id));
    const uncategorized: MenuItem[] = [];

    for (const cat of categories) {
      const catItems = items.filter((item) => item.category_id === cat.id);
      if (catItems.length > 0) {
        groups.push({ category: cat, items: catItems });
      }
    }

    // Items without a matching category
    for (const item of items) {
      if (!categoryIds.has(item.category_id)) {
        uncategorized.push(item);
      }
    }

    if (uncategorized.length > 0) {
      groups.push({
        category: { id: '__uncategorized', name: otherLabel, display_order: 9999 } as Category,
        items: uncategorized,
      });
    }

    return groups;
  }, [items, categories, otherLabel]);

  // Categories that actually have items (for the pill bar)
  const activeCategories = useMemo(() => groupedItems.map((g) => g.category), [groupedItems]);

  // Set up IntersectionObserver to detect which category section is visible
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // Skip observer updates during programmatic scrolling
        if (isScrollingFromClick.current) return;
        // Tout en bas, la derniere categorie gagne (voir onScroll plus bas)
        if (isScrolledToBottom(container)) return;

        // Find the topmost visible section
        let topEntry: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!topEntry || entry.boundingClientRect.top < topEntry.boundingClientRect.top) {
              topEntry = entry;
            }
          }
        }

        if (topEntry) {
          const categoryId = topEntry.target.getAttribute('data-category-id');
          if (categoryId) {
            setSelectedCategory(categoryId);
          }
        }
      },
      {
        root: container,
        // Trigger when a section enters the top 30% of the viewport (ACTIVE_BAND_RATIO)
        rootMargin: '0px 0px -70% 0px',
        threshold: 0,
      },
    );

    // Observe all section elements
    const sections = sectionRefs.current;
    sections.forEach((el) => observer.observe(el));

    // La derniere section est souvent trop courte pour atteindre la bande du haut:
    // l'observateur ne la choisirait jamais. Tout en bas de la liste, on la selectionne
    // et, en quittant le bas, on redonne la main a la section qui croise la bande.
    let pinnedToLast = false;
    const onScroll = () => {
      if (isScrollingFromClick.current || groupedItems.length === 0) return;
      if (isScrolledToBottom(container)) {
        if (clickLock.current) return;
        pinnedToLast = true;
        setSelectedCategory(groupedItems[groupedItems.length - 1].category.id);
      } else if (pinnedToLast) {
        pinnedToLast = false;
        const bandY =
          container.getBoundingClientRect().top + container.clientHeight * ACTIVE_BAND_RATIO;
        let current = groupedItems[0].category.id;
        for (const { category } of groupedItems) {
          const el = sectionRefs.current.get(category.id);
          if (el && el.getBoundingClientRect().top <= bandY) current = category.id;
        }
        setSelectedCategory(current);
      }
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    const releaseClickLock = () => {
      clickLock.current = false;
    };
    const userEvents = ['wheel', 'touchmove', 'pointerdown'] as const;
    userEvents.forEach((e) => container.addEventListener(e, releaseClickLock, { passive: true }));
    const SCROLL_KEYS = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', ' ', 'Home', 'End']);
    const onKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_KEYS.has(e.key)) clickLock.current = false;
    };
    container.addEventListener('keydown', onKeyDown);

    return () => {
      observer.disconnect();
      container.removeEventListener('scroll', onScroll);
      userEvents.forEach((e) => container.removeEventListener(e, releaseClickLock));
      container.removeEventListener('keydown', onKeyDown);
    };
  }, [groupedItems, setSelectedCategory]);

  // Auto-scroll the active pill into view in the horizontal bar
  useEffect(() => {
    const pill = pillRefs.current.get(selectedCategory);
    if (pill && pillBarRef.current) {
      pill.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [selectedCategory]);

  // Handle category pill click - scroll to section
  const handleCategoryClick = useCallback(
    (categoryId: string) => {
      setSelectedCategory(categoryId);
      clickLock.current = true;

      if (categoryId === 'all') {
        // Scroll to top
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const section = sectionRefs.current.get(categoryId);
      if (section && scrollContainerRef.current) {
        isScrollingFromClick.current = true;
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });

        // Re-enable observer after scroll animation completes
        setTimeout(() => {
          isScrollingFromClick.current = false;
        }, SCROLL_ANIMATION_MS);
      }
    },
    [setSelectedCategory],
  );

  // Ref callback to register section elements
  const setSectionRef = useCallback((categoryId: string, el: HTMLElement | null) => {
    if (el) {
      sectionRefs.current.set(categoryId, el);
    } else {
      sectionRefs.current.delete(categoryId);
    }
  }, []);

  // Ref callback to register pill elements
  const setPillRef = useCallback((categoryId: string, el: HTMLButtonElement | null) => {
    if (el) {
      pillRefs.current.set(categoryId, el);
    } else {
      pillRefs.current.delete(categoryId);
    }
  }, []);

  const hasItems = groupedItems.length > 0;

  return (
    <>
      <POSProductFilters
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedCategory}
        categories={activeCategories}
        pillBarRef={pillBarRef}
        setPillRef={setPillRef}
        onCategoryClick={handleCategoryClick}
      />

      {/* Grid - grouped by category with sticky section headers */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto custom-scrollbar">
        {hasItems ? (
          <div className="px-3 sm:px-4 pb-3 sm:pb-4">
            {groupedItems.map(({ category: cat, items: catItems }) => (
              <section
                key={cat.id}
                ref={(el) => setSectionRef(cat.id, el)}
                data-category-id={cat.id}
              >
                <div className="sticky top-0 z-20 bg-app-bg pt-3 pb-2">
                  <h2 className="text-xs font-bold text-app-text-muted uppercase tracking-wider">
                    {cat.name}
                  </h2>
                </div>
                <div className="grid grid-cols-1 @sm:grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 gap-2 pb-4">
                  {catItems.map((item) => (
                    <Button
                      key={item.id}
                      data-testid="pos-menu-item"
                      variant="outline"
                      onClick={() => handleItemClick(item)}
                      className="text-left group bg-app-elevated hover:bg-app-hover hover:border-accent/30 rounded-xl p-2 active:scale-95 flex items-center gap-2.5 relative z-0 h-auto whitespace-normal overflow-visible"
                    >
                      <span className="h-14 w-14 shrink-0 bg-app-card rounded-lg flex items-center justify-center relative overflow-hidden">
                        {item.image_url ? (
                          <Image
                            src={item.image_url}
                            alt=""
                            fill
                            sizes="56px"
                            className="object-cover"
                          />
                        ) : (
                          <HugeiconsIcon
                            size={20}
                            icon={Restaurant01Icon}
                            strokeWidth={1.5}
                            className="text-app-text-muted/40"
                          />
                        )}
                      </span>
                      <span className="block flex-1 min-w-0 pr-5">
                        <span className="block font-semibold text-xs text-app-text leading-tight">
                          {item.name}
                        </span>
                        <span className="block text-[11px] font-bold text-app-text-secondary mt-0.5">
                          {item.price_variants && item.price_variants.length > 0
                            ? t('fromPrice', {
                                price: formatCurrency(
                                  Math.min(item.price, ...item.price_variants.map((v) => v.price)),
                                  currency,
                                ),
                              })
                            : formatCurrency(item.price, currency)}
                        </span>
                      </span>
                      {cartQuantityMap.has(item.id) && (
                        // Inside the card (top-1 right-1), NOT -top-1 -right-1: the badge
                        // used to overflow the card and get clipped by the scroll
                        // container's overflow-y-auto and hidden behind the sticky
                        // category header (z-20) on the top row. Kept inside so it is
                        // always fully visible; pr-5 on the text column reserves its space.
                        <span className="absolute top-1 right-1 bg-accent text-accent-text min-w-5 h-5 px-1 rounded-full flex items-center justify-center text-[10px] font-bold tabular-nums">
                          {cartQuantityMap.get(item.id) || 0}
                        </span>
                      )}
                    </Button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <AdminEmptyState
            icon={SearchRemoveIcon}
            title={t('noResults')}
            className="h-full border-0"
          />
        )}
      </div>

      {/* Item Customizer Modal */}
      {customizingItem && (
        <POSItemCustomizer
          item={customizingItem}
          currency={currency}
          onAdd={handleCustomizerAdd}
          onClose={() => setCustomizingItem(null)}
        />
      )}
    </>
  );
}
