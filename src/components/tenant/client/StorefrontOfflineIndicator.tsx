'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  CloudUploadIcon,
  RefreshIcon,
  WifiOff01Icon,
} from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useOrderOutbox } from '@/hooks/useOrderOutbox';
import { Button } from '@/components/ui/button';
import { isServerRefusal } from '@/lib/offline/guest-outcome';
import { cn } from '@/lib/utils';

/**
 * Convive-facing network/outbox banner.
 *
 * Mounted app-wide in the storefront shell, so it drains the durable order
 * outbox on reconnect / refocus while the customer is anywhere in the menu or
 * cart - the client cart queues orders offline via submitOrder, and this is what
 * syncs them. Light-theme convive styling (the storefront forces light theme),
 * distinct from the admin OfflineIndicator's dark tokens.
 *
 * Rendered as an in-flow, non-growing flex child (NOT fixed): it sits above
 * <main#main-content> and pushes it down when visible, so it never overlaps the
 * cart's sticky header and never touches the h-dvh viewport chain. Renders
 * nothing in the normal (online, nothing pending) case.
 */
export function StorefrontOfflineIndicator({ slug }: { slug: string }) {
  const { isOnline, wasOffline } = useNetworkStatus();
  const { pending, rejected, dismissRejected } = useOrderOutbox('guest', slug);
  const t = useTranslations('tenant');

  const showRejected = rejected.length > 0;
  // D6: une commande convive trop vieille (10 min) ne partira plus, et rien ne
  // dit si elle est arrivee : le convive doit appeler un serveur, pas attendre.
  const unconfirmedGuestOrder = rejected.some(
    (entry) => entry.endpoint === '/api/orders' && !isServerRefusal(entry.lastError),
  );
  const showPending = pending > 0;

  if (isOnline && !wasOffline && !showPending && !showRejected) return null;

  return (
    <div className="shrink-0 flex flex-col">
      {(!isOnline || wasOffline) && (
        <div
          className={cn(
            'flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold transition-colors duration-300',
            isOnline && wasOffline ? 'bg-[#16A34A] text-white' : 'bg-[#1A1A1A] text-white',
          )}
        >
          {isOnline ? (
            <>
              <HugeiconsIcon
                icon={RefreshIcon}
                size={16}
                strokeWidth={1.5}
                className="h-4 w-4 animate-spin"
              />
              {t('connectionRestored')}
            </>
          ) : (
            <>
              <HugeiconsIcon
                icon={WifiOff01Icon}
                size={16}
                strokeWidth={1.5}
                className="h-4 w-4 shrink-0"
              />
              <span className="truncate">{t('offlineNotice')}</span>
            </>
          )}
        </div>
      )}

      {showPending && (
        <div className="flex items-center justify-center gap-2 bg-[#FEF3C7] py-2 text-[13px] font-semibold text-[#B45309]">
          <HugeiconsIcon
            icon={CloudUploadIcon}
            size={16}
            strokeWidth={1.5}
            className="h-4 w-4 shrink-0"
          />
          {t('orderQueued', { count: pending })}
        </div>
      )}

      {showRejected && (
        <Button
          type="button"
          variant="ghost"
          onClick={dismissRejected}
          aria-label={t('close')}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none bg-[#FEF2F2] py-2 text-[13px] font-semibold text-[#FF3008] hover:bg-[#FDE2DE] hover:text-[#FF3008]"
        >
          <HugeiconsIcon
            icon={Alert02Icon}
            size={16}
            strokeWidth={1.5}
            className="h-4 w-4 shrink-0"
          />
          {unconfirmedGuestOrder
            ? t('orderExpiredCallWaiter')
            : t('orderQueuedFailed', { count: rejected.length })}
        </Button>
      )}
    </div>
  );
}
