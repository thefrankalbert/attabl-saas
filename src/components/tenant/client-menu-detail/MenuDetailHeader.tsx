'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  Cancel01Icon,
  Location01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import { useAppShell } from '@/components/tenant/app-shell/app-shell-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { HIT_AREA_ROW } from '@/lib/ui/hit-area';

interface MenuDetailHeaderProps {
  tenantName: string;
  headerSubtitle: string;
  canSwitchMenu: boolean;
  showSearch: boolean;
  searchQuery: string;
  onBack: () => void;
  onOpenMenuSheet: () => void;
  onToggleSearch: () => void;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  /** Resultats de recherche, poses juste sous l'en-tete. */
  children?: ReactNode;
}

export default function MenuDetailHeader({
  tenantName,
  headerSubtitle,
  canSwitchMenu,
  showSearch,
  searchQuery,
  onBack,
  onOpenMenuSheet,
  onToggleSearch,
  onSearchChange,
  onClearSearch,
  children,
}: MenuDetailHeaderProps) {
  const t = useTranslations('tenant');
  const { platform } = useAppShell();

  // Titre centre comme sur le panier et le suivi (iOS) ; a gauche sur Android.
  const titleAlign = platform === 'android' ? 'items-start text-left' : 'items-center text-center';

  const headerTitleInner = (
    <>
      <div
        className={cn(
          'flex w-full min-w-0 items-center gap-1',
          platform !== 'android' && 'justify-center',
        )}
      >
        <h1 className="text-[17px] font-semibold leading-[1.15] tracking-[-0.4px] text-[#1A1A1A] line-clamp-2 break-words">
          {t('menuTitle')} {tenantName}
        </h1>
        {canSwitchMenu && (
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={16}
            strokeWidth={2}
            className="flex-shrink-0 text-[#1A1A1A]"
            aria-hidden="true"
          />
        )}
      </div>
      {/* Toucher le titre ne se devine pas: la fleche et ce texte le disent. */}
      {canSwitchMenu && !headerSubtitle && (
        <span className="mt-px text-[11.5px] font-medium text-[#1A1A1A] underline">
          {t('changeMenu')}
        </span>
      )}
      {headerSubtitle && (
        <div className="mt-px flex items-center gap-1 text-[11.5px] text-[#737373]">
          <HugeiconsIcon
            icon={Location01Icon}
            size={11}
            strokeWidth={2}
            className="w-[11px] h-[11px] flex-shrink-0"
          />
          <span className="truncate">{headerSubtitle}</span>
          {canSwitchMenu && (
            <span className="flex-shrink-0 font-medium text-[#1A1A1A] underline">
              {t('changeMenu')}
            </span>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className="sticky top-0 z-40 bg-white border-b border-[#EEEEEE]">
      {/* Row 1: back + title/subtitle + search toggle */}
      <div className="px-[14px] py-3 flex items-center gap-2.5">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          data-nav-dir="back"
          className="w-[38px] h-[38px] rounded-full flex-shrink-0 -ml-1.5 relative before:absolute before:-inset-[3px] before:rounded-full before:content-['']"
          aria-label={t('ariaGoBack')}
        >
          <HugeiconsIcon
            icon={platform === 'android' ? ArrowLeft02Icon : ArrowLeft01Icon}
            size={22}
            strokeWidth={1.5}
            className={platform === 'android' ? 'text-[#1A1A1A]' : 'text-[var(--brand-accent)]'}
          />
        </Button>
        {canSwitchMenu ? (
          <Button
            variant="ghost"
            onClick={onOpenMenuSheet}
            aria-haspopup="dialog"
            className={cn(
              HIT_AREA_ROW,
              'flex h-auto min-w-0 flex-1 flex-col gap-0 p-0 hover:bg-transparent',
              titleAlign,
            )}
          >
            {headerTitleInner}
          </Button>
        ) : (
          <div className="min-w-0 flex-1">{headerTitleInner}</div>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleSearch}
          className="w-[38px] h-[38px] rounded-full flex-shrink-0 relative before:absolute before:-inset-[3px] before:rounded-full before:content-['']"
          aria-label={t('searchMenu')}
        >
          {showSearch ? (
            <HugeiconsIcon
              icon={Cancel01Icon}
              size={20}
              strokeWidth={1.5}
              className="w-5 h-5 text-[#1A1A1A]"
            />
          ) : (
            <HugeiconsIcon
              icon={Search01Icon}
              size={20}
              strokeWidth={1.5}
              className="w-5 h-5 text-[#1A1A1A]"
            />
          )}
        </Button>
      </div>
      {/* Row 2: search input (toggled by the header icon) */}
      {showSearch && (
        <div className="px-3 pb-2">
          <div className="flex h-10 items-center gap-2.5 rounded-[var(--radius-search)] border border-[#EEEEEE] bg-[#F6F6F6] px-3">
            <HugeiconsIcon
              icon={Search01Icon}
              size={17}
              strokeWidth={2}
              className="w-[17px] h-[17px] flex-shrink-0 text-[#737373]"
            />
            <Input
              autoFocus
              type="text"
              placeholder={t('searchMenu')}
              className="h-auto flex-1 border-0 bg-transparent p-0 text-[16px] md:text-[14px] font-medium shadow-none focus-visible:ring-0 text-[#1A1A1A]"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {searchQuery && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onClearSearch}
                aria-label={t('clearSearch')}
                className="w-[18px] h-[18px] shrink-0 rounded-full bg-[#1A1A1A] p-0 hover:bg-[#1A1A1A]"
              >
                <HugeiconsIcon
                  icon={Cancel01Icon}
                  size={11}
                  strokeWidth={2.6}
                  className="w-[11px] h-[11px] text-white"
                />
              </Button>
            )}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
