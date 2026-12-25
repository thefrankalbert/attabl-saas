'use client';

import React, { useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft02Icon,
  Cancel01Icon,
  ChefHatIcon,
  DrinkIcon,
  MaximizeScreenIcon,
  MinimizeScreenIcon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { useLocale, useTimeZone } from 'next-intl';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import type { KDSZoneFilter } from '@/types/admin.types';

interface KitchenFiltersProps {
  activeCount: number;
  completedToday: number;
  viewMode: 'active' | 'completed';
  onViewModeChange: (mode: 'active' | 'completed') => void;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  goBack: () => void;
  isChefView: boolean;
  barDisplayEnabled?: boolean;
  zoneFilter?: KDSZoneFilter;
  onZoneFilterChange?: (zone: KDSZoneFilter) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
}

export default function KitchenFilters({
  activeCount,
  completedToday,
  viewMode,
  onViewModeChange,
  isFullscreen,
  toggleFullscreen,
  goBack,
  isChefView,
  barDisplayEnabled = false,
  zoneFilter = 'all',
  onZoneFilterChange,
  searchQuery,
  onSearchChange,
}: KitchenFiltersProps) {
  const t = useTranslations('kitchen');
  const tc = useTranslations('common');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const [now, setNow] = useState(() => new Date());
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Live clock - update every second
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const dateStr = now.toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
  const timeStr = now.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone,
  });

  return (
    <header className="min-h-12 @sm:h-12 border-b border-app-border flex flex-wrap @sm:flex-nowrap items-center justify-between gap-1 px-2 @sm:px-4 bg-app-bg shrink-0">
      {/* Left: back / search */}
      <div className="flex shrink-0 items-center gap-1">
        {!isFullscreen && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={tc('aria.back')}
            onClick={goBack}
            title={t('backToDashboard')}
          >
            <HugeiconsIcon size={16} icon={ArrowLeft02Icon} strokeWidth={1.5} />
          </Button>
        )}
        {searchOpen ? (
          <div className="flex items-center gap-1 bg-app-elevated rounded-lg px-2 py-1">
            <HugeiconsIcon
              size={16}
              icon={Search01Icon}
              strokeWidth={1.5}
              className="text-app-text-muted shrink-0"
            />
            <Input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="bg-transparent text-base md:text-xs text-app-text placeholder:text-app-text-muted outline-none w-28 @sm:w-56 border-0 shadow-none focus-visible:ring-0 p-0 h-auto"
              autoFocus
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={tc('aria.closeSearch')}
              onClick={() => {
                onSearchChange('');
                setSearchOpen(false);
              }}
              className="h-8 w-8"
            >
              <HugeiconsIcon size={14} icon={Cancel01Icon} strokeWidth={1.5} />
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setSearchOpen(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            aria-label={t('searchLabel')}
          >
            <HugeiconsIcon size={16} icon={Search01Icon} strokeWidth={1.5} />
          </Button>
        )}
      </div>

      {/* Zone filter (only when bar display is enabled) */}
      {barDisplayEnabled && onZoneFilterChange && (
        // Retrecissable et defilant comme les onglets. Sur petit ecran, masque pendant
        // la recherche: a 320 px les deux rangees tombaient a 7 px.
        <ScrollArea
          type="auto"
          className={cn('min-w-0 pt-2 pb-2.5', searchOpen && 'hidden @sm:block')}
        >
          <div className="flex w-max items-center gap-0.5 bg-app-elevated rounded-md p-0.5">
            {(
              [
                { key: 'all' as const, label: t('zoneAll'), icon: null },
                { key: 'kitchen' as const, label: t('zoneKitchen'), icon: ChefHatIcon },
                { key: 'bar' as const, label: t('zoneBar'), icon: DrinkIcon },
              ] as const
            ).map(({ key, label, icon: Icon }) => (
              <Button
                key={key}
                type="button"
                variant={zoneFilter === key ? 'default' : 'ghost'}
                onClick={() => onZoneFilterChange(key)}
                className={cn(
                  'flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold tracking-wide h-auto',
                  zoneFilter === key
                    ? 'bg-accent text-accent-text shadow-sm'
                    : 'text-app-text-muted hover:text-app-text',
                )}
              >
                {Icon && <HugeiconsIcon icon={Icon} size={12} strokeWidth={1.5} />}
                {label}
              </Button>
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      )}

      {/* Center: active / completed tabs */}
      {isChefView && (
        // ScrollArea shadcn (barre visible si ca deborde): a 320 px les onglets defilent
        // au lieu de pousser le bouton plein ecran hors de l'ecran.
        // Sous @sm ils passent sur leur propre ligne: a 375 px "TERMINEES" etait coupe.
        <ScrollArea
          type="auto"
          className={cn(
            'min-w-0 pt-2 pb-2.5 order-last basis-full @sm:order-none @sm:basis-auto',
            searchOpen && 'hidden @sm:block',
          )}
        >
          <nav className="mx-auto flex w-max items-center bg-app-elevated/50 rounded-full p-0.5">
            {(
              [
                { mode: 'active' as const, label: t('tabActive'), count: activeCount },
                { mode: 'completed' as const, label: t('tabCompleted'), count: completedToday },
              ] as const
            ).map(({ mode, label, count }) => (
              <Button
                key={mode}
                type="button"
                variant="ghost"
                onClick={() => onViewModeChange(mode)}
                className={cn(
                  // px-2.5 below @sm: at 375 px the fullscreen button was pushed off-screen.
                  'flex shrink-0 items-center gap-1.5 px-2.5 @sm:px-4 py-1 rounded-full text-xs font-medium h-auto',
                  viewMode === mode
                    ? 'bg-app-bg text-app-text shadow-sm'
                    : 'text-app-text-muted hover:text-app-text-secondary',
                )}
              >
                {label}
                <span
                  className={cn(
                    'min-w-[18px] h-[18px] flex items-center justify-center rounded-full text-[10px] font-bold tabular-nums',
                    viewMode === mode
                      ? 'bg-accent text-accent-text'
                      : 'bg-app-hover text-app-text-muted',
                  )}
                >
                  {count}
                </span>
              </Button>
            ))}
          </nav>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      )}

      {/* Right: date/time + fullscreen */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="hidden @sm:flex items-center gap-3 text-xs text-app-text-muted tabular-nums">
          <span className="capitalize">{dateStr}</span>
          <span>{timeStr}</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={isFullscreen ? t('exitFullscreen') : t('fullscreen')}
          onClick={toggleFullscreen}
        >
          {isFullscreen ? (
            <HugeiconsIcon size={16} icon={MinimizeScreenIcon} strokeWidth={1.5} />
          ) : (
            <HugeiconsIcon size={16} icon={MaximizeScreenIcon} strokeWidth={1.5} />
          )}
        </Button>
      </div>
    </header>
  );
}
