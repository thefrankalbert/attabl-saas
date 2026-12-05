'use client';

import { useRef, type Dispatch, type SetStateAction } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Clock01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { CenteredSkeleton } from '@/components/shared/CenteredSkeleton';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { MenuItem } from '@/types/admin.types';
import { MenuItemCard } from '@/components/tenant/client/MenuItemCard';
import type { ClientMenuItem } from '@/components/tenant/client/MenuItemCard';
import { CardAddControl } from '@/components/tenant/client/CardAddControl';

interface Props {
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  closeSearch: () => void;
  recent: string[];
  popularItems: ClientMenuItem[];
  searchResults: ClientMenuItem[];
  searchFull: MenuItem[];
  searchLoading: boolean;
  /** La recherche a echoue (429, 500, reseau): ce n'est pas "aucun resultat". */
  searchError: boolean;
  /** Une seule lettre: pas de requete, on demande d'en taper une autre. */
  searchTooShort: boolean;
  fullById: Map<string, MenuItem>;
  openDetail: (id: string) => void;
  pushRecent: (term: string) => void;
  currencyCode: string;
  restaurantId?: string;
}

export function HomeSearchOverlay({
  searchQuery,
  setSearchQuery,
  closeSearch,
  recent,
  popularItems,
  searchResults,
  searchFull,
  searchLoading,
  searchError,
  searchTooShort,
  fullById,
  openDetail,
  pushRecent,
  currencyCode,
  restaurantId,
}: Props) {
  const t = useTranslations('homeHeader');
  const tt = useTranslations('tenant');
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, true);
  // Bloc "rien a montrer": echec de la recherche, terme trop court, ou vraie
  // absence de resultat. Trois messages differents dans le meme emplacement.
  const emptyTitle = searchError
    ? t('searchUnavailable')
    : searchTooShort
      ? t('searchTypeMore')
      : t('searchNoResults');
  const emptyHint = searchError ? t('searchRetryHint') : searchTooShort ? '' : t('searchNoneHint');

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('searchPlaceholder')}
      className="fixed inset-0 z-50 flex flex-col bg-white outline-none"
    >
      <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--color-divider)] px-3.5 py-3">
        <div className="flex h-10 flex-1 items-center gap-2.5 rounded-[var(--radius-search)] border border-[var(--color-divider)] bg-[var(--color-surface-alt)] px-3">
          <HugeiconsIcon
            icon={Search01Icon}
            size={17}
            strokeWidth={2}
            className="h-[17px] w-[17px] shrink-0 text-[var(--color-ink-muted)]"
          />
          <Input
            autoFocus
            type="text"
            placeholder={t('searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-auto flex-1 border-none bg-transparent p-0 text-[16px] md:text-[14px] font-medium tracking-[-0.1px] shadow-none focus-visible:ring-0"
          />
          {searchQuery && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setSearchQuery('')}
              aria-label={t('searchClear')}
              className="h-[18px] w-[18px] shrink-0 rounded-full bg-[var(--color-ink)] p-0 hover:bg-[var(--color-ink)]"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                size={11}
                strokeWidth={2.6}
                className="h-[11px] w-[11px] text-white"
              />
            </Button>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={closeSearch}
          className="shrink-0 px-1 text-[13.5px] font-medium text-[var(--color-ink-2)] hover:bg-transparent"
        >
          {t('searchClose')}
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-10 pt-[18px]">
        {!searchQuery.trim() ? (
          <>
            {recent.length > 0 && (
              <div className="mb-6">
                <div className="mb-3 font-mono text-[11px] font-medium uppercase tracking-[0.5px] text-[var(--color-ink-muted)]">
                  {t('searchRecent')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {recent.map((r) => (
                    <Button
                      key={r}
                      type="button"
                      variant="outline"
                      onClick={() => setSearchQuery(r)}
                      className="h-auto gap-1.5 rounded-[var(--radius-pill)] border-[var(--color-divider)] bg-white px-[13px] py-2 text-[13px] font-medium tracking-[-0.1px] text-[var(--color-ink-2)]"
                    >
                      <HugeiconsIcon
                        icon={Clock01Icon}
                        size={13}
                        strokeWidth={1.5}
                        className="h-[13px] w-[13px] text-[var(--color-ink-soft)]"
                      />
                      {r}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {popularItems.length > 0 && (
              <div>
                <div className="mb-3 font-mono text-[11px] font-medium uppercase tracking-[0.5px] text-[var(--color-ink-muted)]">
                  {t('searchPopular')}
                </div>
                <div>
                  {popularItems.map((item) => {
                    const it = fullById.get(item.id);
                    return (
                      <MenuItemCard
                        key={item.id}
                        item={item}
                        variant="list"
                        currencyCode={currencyCode}
                        onOpen={() => openDetail(item.id)}
                        addControl={
                          it ? (
                            <CardAddControl
                              item={it}
                              restaurantId={restaurantId ?? ''}
                              onOpen={() => openDetail(item.id)}
                              placement="corner"
                              addLabel={tt('ariaAddUpsell', { name: item.name })}
                            />
                          ) : undefined
                        }
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : searchLoading && searchFull.length === 0 ? (
          <div className="px-2 pt-6 text-[var(--color-ink-soft)]">
            <CenteredSkeleton />
          </div>
        ) : searchResults.length > 0 ? (
          <>
            <div className="mb-1 text-[12.5px] font-medium text-[var(--color-ink-muted)]">
              {t('searchResultsCount', {
                count: searchResults.length,
                query: searchQuery.trim(),
              })}
            </div>
            <div>
              {searchResults.map((item) => {
                const it = fullById.get(item.id);
                const openResult = () => {
                  pushRecent(searchQuery);
                  openDetail(item.id);
                };
                return (
                  <MenuItemCard
                    key={item.id}
                    item={item}
                    variant="list"
                    currencyCode={currencyCode}
                    onOpen={openResult}
                    addControl={
                      it ? (
                        <CardAddControl
                          item={it}
                          restaurantId={restaurantId ?? ''}
                          onOpen={openResult}
                          placement="corner"
                          addLabel={tt('ariaAddUpsell', { name: item.name })}
                        />
                      ) : undefined
                    }
                  />
                );
              })}
            </div>
          </>
        ) : (
          <div className="pt-[60px] text-center">
            <div className="mx-auto mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-[var(--radius-modal)] border border-[var(--color-divider)] bg-[var(--color-surface-alt)]">
              <HugeiconsIcon
                icon={Search01Icon}
                size={28}
                strokeWidth={1.6}
                className="h-7 w-7 text-[var(--color-ink-soft)]"
              />
            </div>
            <div className="text-[16px] font-semibold tracking-[-0.3px] text-[var(--color-ink)]">
              {emptyTitle}
            </div>
            {emptyHint && (
              <div className="mt-1.5 text-[13px] text-[var(--color-ink-muted)]">{emptyHint}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
