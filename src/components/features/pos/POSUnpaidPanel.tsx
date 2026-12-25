'use client';

import { useEffect, useId, useRef } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, ReceiptTextIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { cn } from '@/lib/utils';
import { formatCurrencyMinor } from '@/lib/utils/money';
import { dueFor } from '@/services/payment.calc';
import type { UnpaidOrder } from '@/hooks/usePosUnpaidOrders';
import type { Order, CurrencyCode } from '@/types/admin.types';

interface POSUnpaidPanelProps {
  open: boolean;
  onClose: () => void;
  orders: UnpaidOrder[];
  loading: boolean;
  /** The list failed to load: say so (an empty list read as "nothing to settle"). */
  loadFailed?: boolean;
  /** More unpaid orders than the list shows (only the newest are kept). */
  truncatedAt?: number;
  onRetry?: () => void;
  currency: CurrencyCode;
  onSelect: (order: Order) => void;
  /** Opens the order sheet, which takes any amount (deposit, then the rest). */
  onSplit: (order: Order) => void;
  /** The list shows the unpaid orders older than 7 days instead of the recent ones. */
  older: boolean;
  /** null: the count could not be read. */
  olderCount: number | null;
  onShowOlder: (older: boolean) => void;
}

/**
 * Cash-desk panel listing orders awaiting payment (audit C2). Selecting an order
 * routes it to the existing PaymentModal (order mode) -> actionMarkOrderPaid, so
 * the cashier bills the actual QR/served order instead of re-ringing a duplicate.
 * A partly paid order shows its remaining balance (`amount_due`), not its total.
 */
export default function POSUnpaidPanel({
  open,
  onClose,
  orders,
  loading,
  loadFailed = false,
  truncatedAt,
  onRetry,
  currency,
  onSelect,
  onSplit,
  older,
  olderCount,
  onShowOlder,
}: POSUnpaidPanelProps) {
  const t = useTranslations('pos');
  const tc = useTranslations('common');

  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  // Focus stays inside the panel while open and returns on close; Escape closes.
  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div aria-hidden className="absolute inset-0 h-full w-full" onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative flex h-full w-full max-w-md flex-col overflow-hidden border-l border-app-border bg-app-card pb-[env(safe-area-inset-bottom)] outline-none animate-in slide-in-from-right"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-app-border px-4 py-3 shrink-0">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-app-text">
              {t('toSettle')}
            </h2>
            <p className="text-xs text-app-text-muted">{t('toSettleSubtitle')}</p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={tc('cancel')}
            onClick={onClose}
            className="min-h-[44px] min-w-[44px]"
          >
            <HugeiconsIcon size={20} icon={Cancel01Icon} strokeWidth={1.5} />
          </Button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3">
          {(older || olderCount !== 0) && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-app-border px-4 py-2">
              <p className="text-sm text-app-text">
                {older || olderCount === null
                  ? t('toSettleOlderShown')
                  : t('toSettleOlder', { count: olderCount })}
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px] shrink-0"
                onClick={() => onShowOlder(!older)}
              >
                {t(older ? 'toSettleRecentShow' : 'toSettleOlderShow')}
              </Button>
            </div>
          )}
          {truncatedAt !== undefined && !loading && (
            <p className="mb-2 text-xs text-app-text-muted">
              {t(older ? 'toSettleTruncatedOlder' : 'toSettleTruncated', { count: truncatedAt })}
            </p>
          )}
          {loading ? (
            <ListRowsSkeleton rows={4} />
          ) : loadFailed ? (
            <div
              role="alert"
              className="flex flex-col items-center justify-center gap-3 py-16 text-center text-app-text-muted"
            >
              <p className="text-sm">{t('toSettleLoadError')}</p>
              {onRetry && (
                <Button variant="outline" className="min-h-[44px]" onClick={onRetry}>
                  {tc('retry')}
                </Button>
              )}
            </div>
          ) : orders.length === 0 ? (
            <AdminEmptyState
              compact
              icon={ReceiptTextIcon}
              title={t('toSettleEmpty')}
              className="my-8"
            />
          ) : (
            <ul className="flex flex-col gap-2">
              {orders.map((order) => {
                const label = order.order_number || order.table_number || order.id.slice(0, 6);
                const itemCount = (order.items || []).reduce((n, i) => n + (i.quantity || 0), 0);
                // Tableless POS orders store a "CMD-<n>" ticket id in table_number
                // (the column is NOT NULL server-side) - do not title them "Table CMD-n".
                const isRealTable = !!order.table_number && !/^CMD-/i.test(order.table_number);
                return (
                  <li
                    key={order.id}
                    className="overflow-hidden rounded-xl border border-app-border bg-app-elevated"
                  >
                    <Button
                      variant="ghost"
                      onClick={() => onSelect(order)}
                      className={cn(
                        'flex h-auto w-full items-center justify-between gap-3 rounded-none px-4 py-3 text-left',
                        'min-h-[44px] hover:bg-app-bg focus-visible:ring-inset focus-visible:ring-offset-0',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-app-text">
                          {isRealTable
                            ? t('tableWithNumber', { table: order.table_number })
                            : `#${label}`}
                        </span>
                        <span className="block truncate text-xs text-app-text-muted">
                          {/* Do not repeat the order number when it is already the title */}
                          {isRealTable && order.order_number
                            ? `#${order.order_number} - ${t('itemsCount', { count: itemCount })}`
                            : t('itemsCount', { count: itemCount })}
                        </span>
                        {(order.house_account_id || order.has_refund) && (
                          <span className="block truncate text-xs text-app-text-muted">
                            {t(
                              order.house_account_id ? 'toSettleHouseAccount' : 'toSettleRefunded',
                            )}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-right text-sm font-bold text-app-text">
                        {order.amount_due != null && (
                          <span className="block text-xs font-medium text-status-warning">
                            {t('toSettleRemaining')}
                          </span>
                        )}
                        {/* What the payment screen will ask for: total + the tip the
                            customer already left (it used to show the total alone,
                            5 000 here and 5 500 on the next screen). */}
                        {formatCurrencyMinor(
                          order.amount_due ??
                            dueFor({
                              total: order.total_price ?? 0,
                              tip_amount: order.tip_amount ?? 0,
                              display_currency: null,
                            }),
                          currency,
                        )}
                      </span>
                    </Button>
                    {/* Une note deja payee en partie s'ouvre d'elle-meme sur sa fiche. */}
                    {order.payment_status !== 'partial' && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => onSplit(order)}
                        className="min-h-[44px] w-full justify-start rounded-none border-t border-app-border px-4 text-sm text-app-text-secondary focus-visible:ring-inset focus-visible:ring-offset-0"
                        aria-label={t('toSettleSplitLabel', {
                          name: isRealTable
                            ? t('tableWithNumber', { table: order.table_number })
                            : `#${label}`,
                        })}
                      >
                        {t('toSettleSplit')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
