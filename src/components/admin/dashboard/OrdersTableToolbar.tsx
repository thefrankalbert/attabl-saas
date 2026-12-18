'use client';

import type { Dispatch, SetStateAction } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Layout3ColumnIcon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ColKey, TabKey } from './orders-table.constants';
import { OPTIONAL_COL_CLS, TYPE_COL_CLS } from './orders-table.constants';

interface OrdersTableToolbarProps {
  tab: TabKey;
  counts: Record<TabKey, number>;
  onChangeTab: (key: TabKey) => void;
  cols: Record<ColKey, boolean>;
  setCols: Dispatch<SetStateAction<Record<ColKey, boolean>>>;
  adminBase: string;
}

export function OrdersTableToolbar({
  tab,
  counts,
  onChangeTab,
  cols,
  setCols,
  adminBase,
}: OrdersTableToolbarProps) {
  const t = useTranslations('admin');

  const TABS: { key: TabKey; label: string }[] = [
    { key: 'all', label: t('tabAll') },
    { key: 'pending', label: t('tabPending') },
    { key: 'kitchen', label: t('tabKitchen') },
    { key: 'served', label: t('tabServed') },
    { key: 'cancelled', label: t('tabCancelled') },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Sous lg les cinq onglets ne tiennent pas sur une ligne: liste deroulante
          (patron du bloc shadcn dashboard-01). */}
      <Select value={tab} onValueChange={(v) => onChangeTab(v as TabKey)}>
        <SelectTrigger
          className="h-8 w-auto gap-2 text-[13px] lg:hidden"
          aria-label={t('colStatus')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TABS.map(({ key, label }) => (
            <SelectItem key={key} value={key}>
              {`${label} (${counts[key]})`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="hidden gap-0.5 rounded-[0.625rem] bg-[var(--muted)] p-[3px] lg:inline-flex">
        {TABS.map(({ key, label }) => (
          <Button
            key={key}
            type="button"
            variant="ghost"
            onClick={() => onChangeTab(key)}
            className={cn(
              'h-auto gap-1.5 rounded-[0.4rem] px-2.5 py-1 text-[13px] font-normal',
              tab === key
                ? 'bg-[var(--background)] font-medium text-[var(--foreground)] shadow-[0_1px_2px_rgb(0_0_0/0.06)] hover:bg-[var(--background)] hover:text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:bg-transparent hover:text-[var(--foreground)]',
            )}
          >
            {label}
            <span
              className={cn(
                'grid h-4 min-w-[18px] place-items-center rounded-full px-[5px] text-[11px]',
                tab === key
                  ? 'bg-[var(--foreground)] text-[var(--background)]'
                  : 'bg-[var(--muted-foreground)] text-[var(--background)]',
              )}
            >
              {counts[key]}
            </span>
          </Button>
        ))}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-8 gap-1.5 px-3 text-[13px] font-normal"
            >
              <HugeiconsIcon
                icon={Layout3ColumnIcon}
                size={14}
                strokeWidth={1.5}
                className="text-[var(--muted-foreground)]"
              />
              {t('colColumns')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('colColumns')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              className={TYPE_COL_CLS}
              checked={cols.type}
              onCheckedChange={(v) => setCols((c) => ({ ...c, type: !!v }))}
            >
              {t('colType')}
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              className={OPTIONAL_COL_CLS}
              checked={cols.payment}
              onCheckedChange={(v) => setCols((c) => ({ ...c, payment: !!v }))}
            >
              {t('colPayment')}
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              checked={cols.items}
              onCheckedChange={(v) => setCols((c) => ({ ...c, items: !!v }))}
            >
              {t('colItems')}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          asChild
          type="button"
          variant="outline"
          className="h-8 gap-1.5 px-3 text-[13px] font-normal"
        >
          <Link href={`${adminBase}/pos`}>
            <HugeiconsIcon
              icon={PlusSignIcon}
              size={14}
              strokeWidth={1.5}
              className="text-[var(--muted-foreground)]"
            />
            {t('colAdd')}
          </Link>
        </Button>
      </div>
    </div>
  );
}
