'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft01Icon,
  ArrowLeftDoubleIcon,
  ArrowRight01Icon,
  ArrowRightDoubleIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PAGE_SIZE_OPTIONS } from './orders-table.constants';

interface OrdersTableFooterProps {
  selectedCount: number;
  pageSize: number;
  setPageSize: Dispatch<SetStateAction<number>>;
  setPage: Dispatch<SetStateAction<number>>;
  safePage: number;
  pageCount: number;
}

export function OrdersTableFooter({
  selectedCount,
  pageSize,
  setPageSize,
  setPage,
  safePage,
  pageCount,
}: OrdersTableFooterProps) {
  const t = useTranslations('admin');
  const tc = useTranslations('common');

  return (
    <div className="flex flex-wrap items-center gap-3 px-1">
      <div className="flex-1 whitespace-nowrap text-[13px] text-[var(--muted-foreground)]">
        {t('selectedCount', { count: selectedCount })}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
        <div className="flex items-center gap-2 whitespace-nowrap text-[13px] font-medium">
          {t('rowsPerPage')}
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v));
              setPage(0);
            }}
          >
            <SelectTrigger aria-label={t('rowsPerPage')} className="h-[30px] w-[72px] text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZE_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="whitespace-nowrap text-[13px] font-medium">
          {t('pageOf', { page: safePage + 1, total: pageCount })}
        </span>
        <div className="flex gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-[30px]"
            disabled={safePage === 0}
            onClick={() => setPage(0)}
            aria-label={tc('aria.firstPage')}
          >
            <HugeiconsIcon icon={ArrowLeftDoubleIcon} size={15} strokeWidth={1.5} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-[30px]"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            aria-label={tc('previousPage')}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={15} strokeWidth={1.5} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-[30px]"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            aria-label={tc('nextPage')}
          >
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} strokeWidth={1.5} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-[30px]"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage(pageCount - 1)}
            aria-label={tc('aria.lastPage')}
          >
            <HugeiconsIcon icon={ArrowRightDoubleIcon} size={15} strokeWidth={1.5} />
          </Button>
        </div>
      </div>
    </div>
  );
}
