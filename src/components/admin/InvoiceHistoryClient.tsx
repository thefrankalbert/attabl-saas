'use client';

import { useState, useEffect, useCallback } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  Download01Icon,
  FileRemoveIcon,
  LinkSquare02Icon,
} from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { CELL_CLS, HEAD_CLS } from '@/components/admin/dashboard/orders-table.constants';
import { cn } from '@/lib/utils';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import AdminPageHeader from '@/components/admin/AdminPageHeader';

interface StripeInvoice {
  id: string;
  number: string | null;
  status: string | null;
  amount_paid: number;
  amount_due: number;
  currency: string;
  created: number;
  period_start: number;
  period_end: number;
  hosted_invoice_url: string | null;
  invoice_pdf: string | null;
}

interface InvoiceHistoryClientProps {
  hasStripeCustomer: boolean;
}

export default function InvoiceHistoryClient({ hasStripeCustomer }: InvoiceHistoryClientProps) {
  const t = useTranslations('invoices');
  const locale = useLocale();
  const [invoices, setInvoices] = useState<StripeInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchInvoices = useCallback(async () => {
    if (!hasStripeCustomer) {
      setLoading(false);
      return;
    }
    // Reset state on (re)entry so the retry button actually recovers:
    // without this, a past error sticks and the error screen persists
    // even after a successful refetch.
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/invoices');
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      setInvoices(data.invoices || []);
    } catch {
      setError(t('fetchError'));
    } finally {
      setLoading(false);
    }
  }, [hasStripeCustomer, t]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const formatDate = (timestamp: number) => {
    return new Date(timestamp * 1000).toLocaleDateString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const formatAmount = (amount: number, currency: string) => {
    // Stripe amounts are in smallest unit (cents for most currencies, but XAF is zero-decimal)
    const zeroDecimal = [
      'xaf',
      'xof',
      'bif',
      'clp',
      'djf',
      'gnf',
      'jpy',
      'kmf',
      'krw',
      'mga',
      'pyg',
      'rwf',
      'ugx',
      'vnd',
      'vuv',
    ];
    const divisor = zeroDecimal.includes(currency.toLowerCase()) ? 1 : 100;
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: 0,
    }).format(amount / divisor);
  };

  const statusVariant = (
    status: string | null,
  ): 'default' | 'secondary' | 'destructive' | 'outline' => {
    switch (status) {
      case 'paid':
        return 'default';
      case 'open':
        return 'secondary';
      case 'uncollectible':
      case 'void':
        return 'destructive';
      default:
        return 'outline';
    }
  };

  const statusLabel = (status: string | null): string => {
    switch (status) {
      case 'paid':
        return t('statusPaid');
      case 'open':
        return t('statusOpen');
      case 'draft':
        return t('statusDraft');
      case 'uncollectible':
        return t('statusUncollectible');
      case 'void':
        return t('statusVoid');
      default:
        return status || ' - ';
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <div className="shrink-0">
        <AdminPageHeader title={t('title')} />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
        {loading ? (
          <ListRowsSkeleton />
        ) : error ? (
          <div role="alert">
            <AdminEmptyState
              icon={Alert02Icon}
              title={error}
              action={
                <Button variant="outline" size="sm" onClick={fetchInvoices}>
                  {t('retry')}
                </Button>
              }
            />
          </div>
        ) : !hasStripeCustomer || invoices.length === 0 ? (
          <AdminEmptyState icon={FileRemoveIcon} title={t('empty')} description={t('emptyDesc')} />
        ) : (
          <Card className="overflow-hidden">
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colNumber')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colDate')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-left')}>{t('colPeriod')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('colAmount')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-center')}>{t('colStatus')}</TableHead>
                    <TableHead className={cn(HEAD_CLS, 'text-right')}>{t('colActions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className={CELL_CLS}>
                        <span className="text-sm font-medium text-app-text">
                          {inv.number || ' - '}
                        </span>
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-app-text-secondary')}>
                        {formatDate(inv.created)}
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-app-text-secondary')}>
                        {formatDate(inv.period_start)} → {formatDate(inv.period_end)}
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-right')}>
                        <span className="text-sm font-bold text-app-text tabular-nums">
                          {formatAmount(inv.amount_paid, inv.currency)}
                        </span>
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-center')}>
                        <Badge
                          variant={statusVariant(inv.status)}
                          className={cn(
                            'text-[10px]',
                            inv.status === 'paid' &&
                              'border border-[var(--border)] text-[var(--success)]',
                          )}
                        >
                          {statusLabel(inv.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className={cn(CELL_CLS, 'text-right')}>
                        <div className="flex items-center justify-end gap-1">
                          {inv.invoice_pdf && (
                            <a
                              href={inv.invoice_pdf}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 min-h-[44px] text-xs font-medium text-app-text-secondary hover:text-app-text transition-colors"
                            >
                              <HugeiconsIcon icon={Download01Icon} size={14} strokeWidth={1.5} />
                              PDF
                            </a>
                          )}
                          {inv.hosted_invoice_url && (
                            <a
                              href={inv.hosted_invoice_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 min-h-[44px] text-xs font-medium text-primary hover:underline transition-colors"
                            >
                              <HugeiconsIcon icon={LinkSquare02Icon} size={14} strokeWidth={1.5} />
                              {t('view')}
                            </a>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-app-border">
              {invoices.map((inv) => (
                <div key={inv.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-app-text">{inv.number || ' - '}</span>
                    <Badge
                      variant={statusVariant(inv.status)}
                      className={cn(
                        'text-[10px]',
                        inv.status === 'paid' &&
                          'border border-[var(--border)] text-[var(--success)]',
                      )}
                    >
                      {statusLabel(inv.status)}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-xs text-app-text-secondary">
                    <span>{formatDate(inv.created)}</span>
                    <span className="font-bold text-sm text-app-text tabular-nums">
                      {formatAmount(inv.amount_paid, inv.currency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    {inv.invoice_pdf && (
                      <a
                        href={inv.invoice_pdf}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] text-xs font-medium bg-app-bg rounded-lg text-app-text hover:bg-app-bg transition-colors"
                      >
                        <HugeiconsIcon icon={Download01Icon} size={14} strokeWidth={1.5} />
                        PDF
                      </a>
                    )}
                    {inv.hosted_invoice_url && (
                      <a
                        href={inv.hosted_invoice_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[44px] text-xs font-medium text-primary hover:underline transition-colors"
                      >
                        <HugeiconsIcon icon={LinkSquare02Icon} size={14} strokeWidth={1.5} />
                        {t('view')}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
