'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { useDisplayCurrency } from '@/contexts/CurrencyContext';
import { MenuItem } from '@/types/admin.types';

interface MenuSearchResultsProps {
  searchQuery: string;
  searchResults: MenuItem[];
  lang: 'fr' | 'en';
  currency?: string;
  onSelectItem: (item: MenuItem) => void;
}

export default function MenuSearchResults({
  searchQuery,
  searchResults,
  lang,
  currency,
  onSelectItem,
}: MenuSearchResultsProps) {
  const t = useTranslations('tenant');
  const { resolveAndFormatPrice } = useDisplayCurrency();

  return (
    <div className="absolute inset-x-0 top-full h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain bg-white">
      <div className="px-4 pt-2 pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
        {searchResults.length === 0 && (
          <p className="text-center text-sm py-8 text-[#B0B0B0]">
            {t('noSearchResults', { query: searchQuery })}
          </p>
        )}
        {searchResults.length > 0 && (
          <div className="rounded-xl overflow-hidden bg-white border border-[#EEEEEE] shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
            <div className="p-2">
              <h3 className="px-3 py-2 text-[11px] font-medium text-[#B0B0B0] uppercase tracking-[1px]">
                {t('dishesFound')}
              </h3>
              {searchResults.map((item) => {
                const isUnavailable = item.is_available === false;
                return (
                  <Button
                    key={item.id}
                    variant="ghost"
                    disabled={isUnavailable}
                    onClick={isUnavailable ? undefined : () => onSelectItem(item)}
                    className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-left justify-start h-auto hover:bg-[#F6F6F6] disabled:opacity-100"
                  >
                    <div className="flex-1 min-w-0 overflow-hidden">
                      <p
                        className={
                          isUnavailable
                            ? 'text-sm font-bold text-[#B0B0B0] truncate line-through'
                            : 'text-sm font-bold text-[#1A1A1A] truncate'
                        }
                      >
                        {lang === 'en' && item.name_en ? item.name_en : item.name}
                      </p>
                      {isUnavailable && (
                        <p className="text-[11px] font-medium text-[#B0B0B0]">{t('unavailable')}</p>
                      )}
                    </div>
                    <span
                      className={
                        isUnavailable
                          ? 'text-sm font-bold flex-shrink-0 text-[#B0B0B0]'
                          : 'text-sm font-bold flex-shrink-0 text-[#1A1A1A]'
                      }
                    >
                      {resolveAndFormatPrice(item.price, item.prices, currency)}
                    </span>
                    {!isUnavailable && (
                      <HugeiconsIcon
                        icon={ArrowRight01Icon}
                        size={14}
                        strokeWidth={1.5}
                        className="w-3.5 h-3.5 text-[#B0B0B0]"
                      />
                    )}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
