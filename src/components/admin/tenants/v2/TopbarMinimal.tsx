'use client';

import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CircleArrowUp01Icon,
  Logout03Icon,
  Moon02Icon,
  RefreshIcon,
  Sun03Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useUpdateAvailable } from '@/hooks/useUpdateAvailable';

interface TopbarMinimalProps {
  /** Breadcrumb label shown after the brand (e.g. "Admin BluTable", "Plateforme"). */
  crumb: string;
  /** Short initials for the avatar (max 2-3 chars). */
  userInitials: string;
  /** Full display name next to the avatar. */
  userName: string;
  /** Current shell theme, used to pick the toggle icon (Sun in dark, Moon in light). */
  theme?: 'light' | 'dark';
  onLogout?: () => void;
  /** Triggered by the inline refresh control. */
  onRefresh?: () => void;
  /** When true, the refresh control spins and is disabled. */
  isRefreshing?: boolean;
  /** Deploy sha this bundle was built from; drives the update-available control. */
  appVersion?: string;
}

export function TopbarMinimal({
  crumb,
  userInitials,
  userName,
  theme = 'light',
  onLogout,
  onRefresh,
  isRefreshing = false,
  appVersion,
}: TopbarMinimalProps) {
  const t = useTranslations('admin.tenants.commandCenter.topbar');
  const tUpdate = useTranslations('updateBanner');
  const updateAvailable = useUpdateAvailable(appVersion);
  const handleThemeToggle = () => {
    window.dispatchEvent(new CustomEvent('cc:theme:toggle'));
  };

  return (
    <header
      className={cn(
        // Sous 640 px, marges et ecarts reduits, libelles textuels masques: a 375 px le
        // compte et la deconnexion sortaient de l'ecran.
        'flex h-14 shrink-0 items-center gap-2 border-b border-[var(--cc-border)] px-3 sm:gap-[14px] sm:px-8',
      )}
      style={{ color: 'var(--cc-text)' }}
    >
      <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-sm font-medium tracking-tight">
        <div
          className="grid size-[22px] place-items-center rounded-md text-xs font-semibold"
          style={{
            background: 'var(--cc-text)',
            color: 'var(--cc-bg)',
            fontFamily: 'var(--cc-mono)',
          }}
        >
          A
        </div>
        <span className="hidden sm:inline">Attabl</span>
      </div>

      <div
        className="flex min-w-0 items-center gap-2.5 whitespace-nowrap text-[13px]"
        style={{ color: 'var(--cc-text-3)' }}
      >
        <span className="hidden opacity-60 sm:inline">/</span>
        <span className="truncate" style={{ color: 'var(--cc-text-2)' }}>
          {crumb}
        </span>
      </div>

      <div className="flex-1" />

      {updateAvailable && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => window.location.reload()}
          className="relative shrink-0 rounded-md"
          style={{ color: 'var(--cc-accent)' }}
          title={tUpdate('message')}
          aria-label={tUpdate('message')}
        >
          <HugeiconsIcon icon={CircleArrowUp01Icon} strokeWidth={1.5} className="size-4" />
          <span className="absolute right-1 top-1 flex size-2" aria-hidden="true">
            <span
              className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
              style={{ background: 'var(--cc-accent)' }}
            />
            <span
              className="relative inline-flex size-2 rounded-full"
              style={{ background: 'var(--cc-accent)' }}
            />
          </span>
        </Button>
      )}

      {onRefresh && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="shrink-0 rounded-md"
          style={{ color: 'var(--cc-text-2)' }}
          aria-label={t('refresh')}
        >
          <HugeiconsIcon
            icon={RefreshIcon}
            strokeWidth={1.5}
            className={cn('size-4', isRefreshing && 'animate-spin')}
          />
        </Button>
      )}

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={handleThemeToggle}
        className="shrink-0 rounded-md"
        style={{ color: 'var(--cc-text-2)' }}
        aria-label={t('toggleTheme')}
      >
        {theme === 'dark' ? (
          <HugeiconsIcon icon={Sun03Icon} strokeWidth={1.5} className="size-3.5" />
        ) : (
          <HugeiconsIcon icon={Moon02Icon} strokeWidth={1.5} className="size-3.5" />
        )}
      </Button>

      <div
        className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[13px]"
        style={{ color: 'var(--cc-text-2)' }}
      >
        <div
          title={userName}
          className="grid size-6 place-items-center rounded-full text-xs font-semibold"
          style={{
            background: 'linear-gradient(135deg, var(--cc-accent), var(--cc-accent-hover))',
            color: '#ffffff',
            fontFamily: 'var(--cc-mono)',
          }}
        >
          {userInitials}
        </div>
        {/* sr-only sous 640 px: le nom reste lu par les lecteurs d'ecran. */}
        <span className="sr-only flex-col leading-tight sm:not-sr-only sm:flex">
          <span
            className="text-xs font-medium uppercase tracking-[0.08em]"
            style={{ color: 'var(--cc-text-3)' }}
          >
            {t('account')}
          </span>
          <span>{userName}</span>
        </span>
      </div>

      {onLogout && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onLogout}
          className="shrink-0 rounded-md"
          style={{ color: 'var(--cc-text-3)' }}
          aria-label={t('logout')}
        >
          <HugeiconsIcon icon={Logout03Icon} strokeWidth={1.5} className="size-3.5" />
        </Button>
      )}
    </header>
  );
}
