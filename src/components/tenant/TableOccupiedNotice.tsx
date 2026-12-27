'use client';

import { useState, useSyncExternalStore } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { browserStorage } from '@/lib/browser-storage';
import { noopSubscribe } from '@/lib/utils/noop-subscribe';
import { cn } from '@/lib/utils';

interface TableOccupiedNoticeProps {
  /** True when the scanned table already has an open session (computed server-side). */
  occupied: boolean;
  tenantSlug: string;
  tableNumber?: string;
  /** Outer spacing, to line up with the page it sits in. */
  className?: string;
}

/**
 * Soft, dismissible warning shown when a customer ARRIVES at a table that already
 * has an open session (a likely other party). Non-blocking: it never stops the
 * order, it just nudges the customer to check with the staff. Renders nothing
 * when there is no table, the table is free, the customer dismissed it, OR this
 * device already placed an order for this tenant - in which case the open session
 * is the customer's OWN and the warning would be wrong.
 *
 * Colors are solid and have NO dark: variant on purpose: the storefront surface
 * stays light in dark mode, so light-on-light text (amber-100 on white = 1.11:1)
 * was unreadable. amber-900 on amber-50 = 8.7:1, amber-800 on amber-50 = 6.8:1.
 *
 * Occupancy is passed in from the server (no client data fetch - the storefront
 * has no React Query provider); only the own-order suppression reads localStorage.
 */
export function TableOccupiedNotice({
  occupied,
  tenantSlug,
  tableNumber,
  className = 'mx-3 mt-3',
}: TableOccupiedNoticeProps) {
  const t = useTranslations('tenant');
  const [dismissed, setDismissed] = useState(false);

  // A session this device created (by ordering) is not "another party". Read the
  // placed-order ids the cart persists via useSyncExternalStore so it is
  // hydration-safe (server snapshot is false) without a setState-in-effect.
  const ownSession = useSyncExternalStore(
    noopSubscribe,
    () => {
      try {
        const raw = browserStorage.getItem(`attabl_${tenantSlug}_order_ids`);
        const ids = raw ? (JSON.parse(raw) as unknown[]) : [];
        return Array.isArray(ids) && ids.length > 0;
      } catch {
        return false;
      }
    },
    () => false,
  );

  if (!occupied || !tableNumber || dismissed || ownSession) return null;

  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-900',
        className,
      )}
    >
      <HugeiconsIcon
        icon={Alert02Icon}
        size={16}
        strokeWidth={1.5}
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
        aria-hidden
      />
      <p className="flex-1 text-xs leading-snug">
        {t('tableOccupiedNotice', { table: tableNumber })}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0 text-amber-800 hover:bg-amber-200"
        aria-label={t('tableOccupiedDismiss')}
        onClick={() => setDismissed(true)}
      >
        <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.5} className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
