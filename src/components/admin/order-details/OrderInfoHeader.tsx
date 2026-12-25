'use client';

import { useTimeZone, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Call02Icon,
  Clock01Icon,
  HashtagIcon,
  Location01Icon,
  Message01Icon,
  UserIcon,
} from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import type { Order } from '@/types/admin.types';
import { getStatusStyle } from '@/lib/design-tokens';
import { PAYMENT_META } from '@/components/admin/dashboard/orders-table.constants';
import { InfoChip } from './InfoChip';
import { memberDisplayName } from '@/lib/member-display-name';

const PAYMENT_BADGE = {
  paid: 'success',
  pending: 'warning',
  partial: 'warning',
  refunded: 'muted',
  comp: 'info',
} as const;

interface OrderInfoHeaderProps {
  order: Order;
  isComp: boolean;
  statusStyle: ReturnType<typeof getStatusStyle>;
  displayTotal: number;
  tipAmount: number;
  fmt: (amount: number) => string;
  locale: string;
  serviceLabels: Record<string, string>;
}

export function OrderInfoHeader({
  order,
  isComp,
  statusStyle,
  displayTotal,
  tipAmount,
  fmt,
  locale,
  serviceLabels,
}: OrderInfoHeaderProps) {
  const t = useTranslations('orders');
  const ta = useTranslations('admin');
  const tc = useTranslations('common');
  const th = useTranslations('houseAccount');
  const timeZone = useTimeZone();

  return (
    <div className="shrink-0 space-y-3 mb-3">
      {/* Status + total + time - single compact row */}
      <div className="flex items-center gap-3 flex-wrap">
        <Badge className={`${statusStyle.bg} ${statusStyle.text} border-0 text-xs`}>
          <span
            className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${statusStyle.dot} ${statusStyle.pulse ? 'animate-pulse' : ''}`}
          />
          {t(
            `status${order.status.charAt(0).toUpperCase()}${order.status.slice(1)}Card` as Parameters<
              typeof t
            >[0],
          )}
        </Badge>
        {order.service_type && order.service_type !== 'dine_in' && (
          <Badge variant="outline" className="text-[10px]">
            {serviceLabels[order.service_type] || order.service_type}
          </Badge>
        )}
        {isComp && (
          <Badge className="bg-status-info-bg text-status-info border-0 text-[10px]">
            {ta('payComped')}
          </Badge>
        )}
        {order.house_account_id && (
          <Badge variant="outline" className="text-[10px]">
            {th('onTab')}
          </Badge>
        )}
        {/* Un offert a deja sa pastille ci-dessus: pas de doublon. */}
        {!isComp && order.payment_status && Object.hasOwn(PAYMENT_META, order.payment_status) && (
          <Badge variant={PAYMENT_BADGE[order.payment_status]} className="border-0 text-[10px]">
            {ta(PAYMENT_META[order.payment_status].labelKey as Parameters<typeof ta>[0])}
          </Badge>
        )}
        <span className="text-lg font-bold text-app-text ml-auto">
          {fmt(displayTotal + tipAmount)}
        </span>
        {tipAmount > 0 && (
          <span className="text-[10px] text-[var(--success)] font-medium">
            +{fmt(tipAmount)} {ta('tipLabel')}
          </span>
        )}
      </div>

      {/* Info row - inline chips */}
      <div className="flex items-center gap-2 flex-wrap text-xs">
        {/* Pas de table (a emporter, livraison): la pastille restait vide ("#" seul)
            ou affichait "N/A". */}
        {order.table_number && order.table_number !== 'N/A' && (
          <InfoChip
            icon={<HugeiconsIcon icon={HashtagIcon} size={14} strokeWidth={1.5} />}
            value={order.table_number}
          />
        )}
        <InfoChip
          icon={<HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.5} />}
          value={new Date(order.created_at).toLocaleString(locale, { timeZone })}
        />
        <InfoChip
          icon={<HugeiconsIcon icon={UserIcon} size={14} strokeWidth={1.5} />}
          label={t('serverLabel')}
          value={memberDisplayName(order.server, tc('teamMember')) ?? ta('unassigned')}
        />
        {(order.customer_name || order.customer_phone) && (
          <InfoChip
            icon={
              order.customer_phone ? (
                <HugeiconsIcon icon={Call02Icon} size={14} strokeWidth={1.5} />
              ) : (
                <HugeiconsIcon icon={UserIcon} size={14} strokeWidth={1.5} />
              )
            }
            value={[order.customer_name, order.customer_phone].filter(Boolean).join(' - ')}
          />
        )}
        {order.room_number && (
          <InfoChip
            icon={<HugeiconsIcon icon={Location01Icon} size={14} strokeWidth={1.5} />}
            value={order.room_number}
          />
        )}
      </div>

      {/* Notes */}
      {order.notes && (
        <div className="flex items-start gap-1.5 rounded-lg border border-status-warning/20 bg-status-warning-bg px-2.5 py-1.5">
          <HugeiconsIcon
            size={14}
            icon={Message01Icon}
            strokeWidth={1.5}
            className="text-status-warning shrink-0 mt-0.5"
          />
          <p className="min-w-0 break-words text-xs text-status-warning">{order.notes}</p>
        </div>
      )}
    </div>
  );
}
