'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Store01Icon } from '@hugeicons/core-free-icons';
import { ArrowRight, ArrowUpCircle, LogOut, Moon, Plus, RefreshCw, Search, Sun } from '@/lib/icons';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useUpdateAvailable } from '@/hooks/useUpdateAvailable';
import { initialsFor } from '@/app/admin/tenants/command-center.derive';
import { cn } from '@/lib/utils';
import { BUTTON_SIZE, ICON_SIZE } from './format';

interface TenantsHeaderProps {
  title: string;
  /** Precision sous le titre (chiffres limites aux 50 premiers). */
  note?: string;
  /** Nombre d'etablissements cherchables; la recherche apparait au-dela de 6. */
  searchCount: number;
  onSearch: () => void;
  isSuperAdmin: boolean;
  onRefresh: () => void;
  isRefreshing: boolean;
  /** Absent: pas d'ajout (super administrateur). */
  onAdd?: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  userName: string;
  appVersion?: string;
}

export function TenantsHeader(props: TenantsHeaderProps) {
  const t = useTranslations('admin.tenants.commandCenter.header');
  const tConsole = useTranslations('admin.platform');
  const tUpdate = useTranslations('updateBanner');
  const updateAvailable = useUpdateAvailable(props.appVersion);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-3 sm:px-6">
      <div className="min-w-0">
        <h1 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <HugeiconsIcon icon={Store01Icon} className="size-4 shrink-0" />
          <span className="truncate">{props.title}</span>
        </h1>
        {props.note && <p className="truncate text-xs text-muted-foreground">{props.note}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
        {props.searchCount > 6 && (
          <>
            <Button
              variant="outline"
              className={cn('hidden w-72 justify-start text-muted-foreground lg:flex', BUTTON_SIZE)}
              onClick={props.onSearch}
            >
              <Search className="size-4" />
              {t('searchAmong', { count: props.searchCount })}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={cn('lg:hidden', ICON_SIZE)}
              onClick={props.onSearch}
              aria-label={t('search')}
            >
              <Search className="size-4" />
            </Button>
          </>
        )}
        {props.isSuperAdmin && (
          <Button asChild variant="outline" className={BUTTON_SIZE}>
            <Link href="/admin/platform" aria-label={tConsole('banner')}>
              <span className="hidden md:inline">{tConsole('banner')}</span>
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        )}
        {updateAvailable && (
          <Button
            variant="ghost"
            size="icon"
            className={cn('text-primary', ICON_SIZE)}
            onClick={() => window.location.reload()}
            title={tUpdate('message')}
            aria-label={tUpdate('message')}
          >
            <ArrowUpCircle className="size-4 animate-pulse" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className={ICON_SIZE}
          onClick={props.onRefresh}
          disabled={props.isRefreshing}
          aria-label={t('refresh')}
        >
          <RefreshCw className={cn('size-4', props.isRefreshing && 'animate-spin')} />
        </Button>
        {props.onAdd && (
          <Button
            className={cn('max-sm:px-2.5', BUTTON_SIZE)}
            onClick={props.onAdd}
            aria-label={t('add')}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">{t('add')}</span>
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className={ICON_SIZE}
          onClick={props.onToggleTheme}
          aria-label={t('toggleTheme')}
        >
          {props.isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <Avatar className="size-7" title={props.userName}>
          <AvatarFallback className="text-xs font-semibold">
            {initialsFor(props.userName)}
          </AvatarFallback>
        </Avatar>
        {/* sr-only sous 1280px: le nom reste lu par les lecteurs d'ecran. */}
        <span className="sr-only max-w-40 truncate text-xs xl:not-sr-only">{props.userName}</span>
        <Button
          variant="ghost"
          size="icon"
          className={ICON_SIZE}
          onClick={props.onLogout}
          aria-label={t('logout')}
        >
          <LogOut className="size-4" />
        </Button>
      </div>
    </header>
  );
}
