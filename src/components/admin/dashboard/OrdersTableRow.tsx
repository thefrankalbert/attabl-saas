'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  Clock01Icon,
  CreditCardIcon,
  MoreVerticalIcon,
  ViewIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Order } from '@/types/admin.types';
import { CELL_CLS, ORDER_COL_CLS, OPTIONAL_COL_CLS, type ColKey } from './orders-table.constants';
import { useOrderRowView } from './use-order-row-view';

interface OrdersTableRowProps {
  order: Order;
  cols: Record<ColKey, boolean>;
  selected: boolean;
  onToggle: (id: string) => void;
  adminBase: string;
  locale: string;
  /** null until hydrated: time-of-day and age are browser-only (clock + timezone). */
  nowMs: number | null;
  formatValue: (n: number) => string;
}

export function OrdersTableRow({
  order: o,
  cols,
  selected,
  onToggle,
  adminBase,
  locale,
  nowMs,
  formatValue,
}: OrdersTableRowProps) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');
  const v = useOrderRowView(o, locale, nowMs);
  return (
    <TableRow key={o.id}>
      <TableCell className={CELL_CLS}>
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(o.id)}
          aria-label={tc('aria.selectOrder')}
        />
      </TableCell>
      <TableCell className={cn(CELL_CLS, ORDER_COL_CLS)}>
        <span className="flex flex-col items-start gap-[3px]">
          {/* Long numbers (CMD-20260403-001) shortened for display: #001 */}
          <Link
            href={`${adminBase}/orders/${o.id}`}
            title={o.order_number || undefined}
            className="font-mono text-[13px] font-medium text-[var(--foreground)] hover:underline"
          >
            {v.shortNumber}
          </Link>
          {cols.items && (
            <span
              className="max-w-full truncate text-xs text-[var(--muted-foreground)]"
              data-troncature-voulue=""
              title={v.itemNames}
            >
              {v.itemNames}
            </span>
          )}
        </span>
      </TableCell>
      <TableCell className={cn(CELL_CLS, 'lg:max-xl:min-w-32 lg:max-xl:whitespace-normal')}>
        <span className="flex flex-col items-start gap-[3px]">
          <span className="text-[13px] font-medium tabular-nums">{v.timeLabel}</span>
          <span
            className="inline-flex items-center gap-1 rounded-full px-[7px] py-px text-[11px]"
            style={{ background: v.tone.bg, color: v.tone.fg }}
          >
            <HugeiconsIcon icon={Clock01Icon} size={11} strokeWidth={1.5} />
            {v.rel}
          </span>
        </span>
      </TableCell>
      {cols.type && (
        <TableCell className={cn(CELL_CLS, OPTIONAL_COL_CLS)}>
          {v.channel ? (
            <span className="inline-flex items-center rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
              {v.channel}
            </span>
          ) : (
            <span className="text-[var(--muted-foreground)]">-</span>
          )}
        </TableCell>
      )}
      <TableCell className={CELL_CLS}>
        <span className="inline-flex items-center gap-1.5 rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
          <HugeiconsIcon
            icon={v.meta.icon}
            size={13}
            strokeWidth={1.5}
            className={cn(v.meta.className, v.meta.spin && 'animate-spin')}
          />
          {v.statusLabel}
        </span>
      </TableCell>
      {cols.payment && (
        <TableCell className={cn(CELL_CLS, OPTIONAL_COL_CLS)}>
          {v.pay ? (
            <span className="inline-flex items-center gap-[5px] rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
              <HugeiconsIcon
                icon={CreditCardIcon}
                size={13}
                strokeWidth={1.5}
                className={v.pay.color}
              />
              {v.payLabel}
            </span>
          ) : (
            <span className="text-[var(--muted-foreground)]">-</span>
          )}
        </TableCell>
      )}
      <TableCell className={cn(CELL_CLS, 'text-right tabular-nums')}>
        {formatValue(o.total_price)}
      </TableCell>
      <TableCell className={cn(CELL_CLS, 'w-10')}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7"
              aria-label={t('rowMenuLabel')}
            >
              <HugeiconsIcon icon={MoreVerticalIcon} size={15} strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`${adminBase}/orders/${o.id}`}>
                <HugeiconsIcon icon={ViewIcon} size={16} strokeWidth={1.5} />
                {t('rowView')}
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}
