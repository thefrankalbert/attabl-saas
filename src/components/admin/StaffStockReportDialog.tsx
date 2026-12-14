'use client';

import { formatQuantity } from '@/lib/inventory/quantity-format';
import { useState, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import { useStaffStockReport } from '@/hooks/queries/useStaffStockReport';

type ReportPeriod = '7d' | '30d' | 'month';

interface StaffStockReportDialogProps {
  tenantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function StaffStockReportDialog({
  tenantId,
  open,
  onOpenChange,
}: StaffStockReportDialogProps) {
  const t = useTranslations('stockHistory');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [period, setPeriod] = useState<ReportPeriod>('7d');

  const { startISO, endISO } = useMemo(() => {
    const now = new Date();
    const end = now.toISOString();
    if (period === '7d') {
      const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      return { startISO: start, endISO: end };
    }
    if (period === '30d') {
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      return { startISO: start, endISO: end };
    }
    // 'month': start of current month
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    return { startISO: start, endISO: end };
  }, [period]);

  const {
    data = [],
    isLoading,
    error,
    refetch,
  } = useStaffStockReport(tenantId, startISO, endISO, open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-full">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HugeiconsIcon icon={UserGroupIcon} size={16} strokeWidth={1.5} />
            {t('staffReportTitle')}
          </DialogTitle>
          <DialogDescription>{t('staffReportSubtitle')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Period selector */}
          <Select value={period} onValueChange={(v) => setPeriod(v as ReportPeriod)}>
            <SelectTrigger aria-label={t('staffReportPeriodLabel')} className="w-full sm:w-56 h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7d">{t('staffReportPeriod7')}</SelectItem>
              <SelectItem value="30d">{t('staffReportPeriod30')}</SelectItem>
              <SelectItem value="month">{t('staffReportPeriodMonth')}</SelectItem>
            </SelectContent>
          </Select>

          {/* Content area */}
          {isLoading ? (
            <ListRowsSkeleton rows={4} />
          ) : error ? (
            <div role="alert">
              <AdminEmptyState
                icon={Alert02Icon}
                title={t('staffReportError')}
                action={
                  <Button variant="outline" size="sm" onClick={() => refetch()}>
                    {tc('retry')}
                  </Button>
                }
              />
            </div>
          ) : data.length === 0 ? (
            <AdminEmptyState icon={UserGroupIcon} title={t('staffReportEmpty')} />
          ) : (
            <div className="max-h-[60vh] overflow-auto rounded-lg border border-app-border/60">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={HEAD_CLS}>{t('staffReportColAuthor')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColOut')}
                    </TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColIn')}
                    </TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColCount')}
                    </TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColManualRemove')}
                    </TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColAdjustment')}
                    </TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>
                      {t('staffReportColOrderDestock')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((row, idx) => (
                    <TableRow key={row.author_id ?? idx}>
                      <TableCell className={cn(CELL_CLS, 'font-medium')}>
                        {row.author_name ?? t('unattributed')}
                      </TableCell>
                      <TableCell
                        className={cn(
                          CELL_CLS,
                          'text-right tabular-nums text-status-error font-semibold',
                        )}
                      >
                        {formatQuantity(row.out_qty, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          CELL_CLS,
                          'text-right tabular-nums text-status-success font-semibold',
                        )}
                      >
                        {formatQuantity(row.in_qty, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
                      >
                        {row.movements_count}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
                      >
                        {formatQuantity(row.manual_remove_qty, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-secondary')}
                      >
                        {formatQuantity(row.adjustment_out_qty, locale)}
                      </TableCell>
                      <TableCell
                        className={cn(CELL_CLS, 'text-right tabular-nums text-app-text-muted')}
                      >
                        {formatQuantity(row.order_destock_qty, locale)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
