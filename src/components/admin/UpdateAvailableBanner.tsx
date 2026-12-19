'use client';

import { useTranslations } from 'next-intl';
import { RefreshIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item';
import { useUpdateAvailable } from '@/hooks/useUpdateAvailable';

interface UpdateAvailableBannerProps {
  /** Deploy sha the current page was served with (from APP_VERSION, server-baked). */
  currentVersion: string;
  /** When the sidebar is collapsed, render icon-only (label hidden, kept in tooltip). */
  collapsed?: boolean;
}

/**
 * Shows a dismissable "new version available" banner in the admin shell when a
 * newer deployment is detected, with a manual Refresh button (Claude-desktop
 * style). Detection lives in useUpdateAvailable (polls /api/version on an
 * interval + on focus), so a staff member who leaves the dashboard open picks up
 * updates without a service worker (the SW was removed - it served stale cache;
 * see PR #201).
 *
 * Rendered as a discreet row at the bottom of the sidebar, just under the
 * account block. The button reloads to the new deploy.
 */
export function UpdateAvailableBanner({
  currentVersion,
  collapsed = false,
}: UpdateAvailableBannerProps) {
  const t = useTranslations('updateBanner');
  const updateAvailable = useUpdateAvailable(currentVersion);

  if (!updateAvailable) return null;

  const reload = () => window.location.reload();

  if (collapsed) {
    return (
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={reload}
        title={t('message')}
        aria-label={t('message')}
        className="mx-auto mt-1 border-status-info text-status-info"
      >
        <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
      </Button>
    );
  }

  return (
    <Item variant="outline" size="sm" role="status" className="mt-1 gap-2 px-3">
      <ItemContent>
        <ItemTitle className="whitespace-nowrap">{t('sidebarLabel')}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <Button type="button" variant="outline" size="sm" onClick={reload}>
          {t('refresh')}
        </Button>
      </ItemActions>
    </Item>
  );
}
