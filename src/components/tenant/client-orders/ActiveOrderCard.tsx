'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight02Icon } from '@hugeicons/core-free-icons';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { formatAmount, getCurrencySymbol } from '@/lib/utils/currency';
import { grandTotal, type OrderRecord } from './types';
import { useStorefrontHref } from '@/lib/storefront-href';

interface ActiveOrderCardProps {
  order: OrderRecord;
  tenantSlug: string;
  currency: string;
}

export function ActiveOrderCard({ order, tenantSlug, currency }: ActiveOrderCardProps) {
  const href = useStorefrontHref(tenantSlug);
  const t = useTranslations('tenant');
  const locale = useLocale();
  const timeZone = useTimeZone();

  const activeStatusLabel: Record<string, string> = {
    pending: t('statusPending'),
    confirmed: t('statusConfirmed'),
    preparing: t('trackerPreparing'),
    ready: t('statusReady'),
  };

  const thumbs = (order.items || []).filter((i) => i.image_url).slice(0, 3);

  return (
    <Link
      href={href(`/order-confirmed?orderId=${order.id}&view=tracking`)}
      className="block overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-divider)] bg-white"
    >
      <div className="px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-tag)] bg-[var(--color-brand-light)] px-2 py-[3px] font-mono text-[10.5px] font-medium uppercase tracking-[0.3px] text-[var(--color-brand-dark)]">
              <span className="track-pulse h-1.5 w-1.5 rounded-full bg-[var(--color-brand)]" />
              {activeStatusLabel[order.status] ?? order.status}
            </span>
            <div className="mt-2 text-[18px] font-semibold tracking-[-0.5px] text-[var(--color-ink)]">
              {t('orderedAt')}{' '}
              {new Date(order.created_at).toLocaleTimeString(locale, {
                hour: '2-digit',
                minute: '2-digit',
                timeZone,
              })}
            </div>
            {!order.amountsHidden && (
              <div className="text-[13px] font-semibold tabular-nums text-[var(--color-ink)]">
                {formatAmount(grandTotal(order), currency)} {getCurrencySymbol(currency)}
              </div>
            )}
            <div className="mt-px font-mono text-[11.5px] text-[var(--color-ink-muted)]">
              {order.order_number}
              {order.table_number ? ` - ${t('table')} ${order.table_number}` : ''}
            </div>
          </div>
          {thumbs.length > 0 && (
            <div className="flex shrink-0">
              {thumbs.map((it, i) => (
                <div
                  key={i}
                  className="h-11 w-11 overflow-hidden rounded-[var(--radius-search)] border-2 border-white"
                  style={{ marginLeft: i === 0 ? 0 : -14 }}
                >
                  <Image
                    src={it.image_url!}
                    alt={it.name}
                    width={44}
                    height={44}
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-[var(--color-divider)] bg-[var(--color-surface-alt)] px-4 py-[11px]">
        <span className="text-[12.5px] font-semibold text-[var(--color-ink-2)]">
          {t('trackLive')}
        </span>
        <HugeiconsIcon
          icon={ArrowRight02Icon}
          size={15}
          strokeWidth={2}
          className="h-[15px] w-[15px] text-[var(--color-ink-2)]"
        />
      </div>

      <style jsx>{`
        @keyframes track-pulse {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.35;
          }
        }
        .track-pulse {
          animation: track-pulse 1.6s ease-in-out infinite;
        }
      `}</style>
    </Link>
  );
}
