'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations, useLocale } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, PlusSignIcon, Task01Icon } from '@hugeicons/core-free-icons';
import type { ColumnDef } from '@tanstack/react-table';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Row } from '@/components/shared/FieldRow';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';

import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { ResponsiveDataTable, SortableHeader } from '@/components/admin/ResponsiveDataTable';
import { actionOpenStockCount } from '@/app/actions/stock-count';
import { usePermissions } from '@/hooks/usePermissions';
import { useStockCounts } from '@/hooks/queries/useStockCounts';
import type { StockCount, StockCountStatus } from '@/types/inventory.types';
import { isEnterToSubmit } from '@/lib/utils/enter-key';

interface StockCountClientProps {
  tenantId: string;
}

function StatusBadge({ status }: { status: StockCountStatus }) {
  const t = useTranslations('inventory');
  const variants: Record<StockCountStatus, 'default' | 'secondary' | 'destructive'> = {
    open: 'default',
    committed: 'secondary',
    cancelled: 'destructive',
  };
  const labels: Record<StockCountStatus, string> = {
    open: t('countStatusOpen'),
    committed: t('countStatusCommitted'),
    cancelled: t('countStatusCancelled'),
  };
  return <Badge variant={variants[status]}>{labels[status]}</Badge>;
}

export default function StockCountClient({ tenantId }: StockCountClientProps) {
  const t = useTranslations('inventory');
  const tc = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [isNewCountOpen, setIsNewCountOpen] = useState(false);
  // Ouvrir un comptage = `inventory.edit` cote serveur (chef: lecture seule).
  const canEdit = usePermissions().can('inventory.edit');
  const [reference, setReference] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // isPending, not isLoading (audit C-018): isLoading also needs fetchStatus,
  // which query-core forces to 'idle' on the server and 'fetching' on the first
  // client render, so the two rendered different branches (hydration error).
  const { data: counts = [], isPending: isLoading, isError, refetch } = useStockCounts(tenantId);

  const columns: ColumnDef<StockCount, unknown>[] = [
    {
      accessorKey: 'reference',
      header: ({ column }) => (
        <SortableHeader column={column}>{t('countColReference')}</SortableHeader>
      ),
      cell: ({ row }) => (
        <span className="text-sm font-medium">
          {row.original.reference ?? t('countNoReference')}
        </span>
      ),
    },
    {
      accessorKey: 'status',
      header: ({ column }) => <SortableHeader column={column}>{tc('status')}</SortableHeader>,
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'created_at',
      header: ({ column }) => <SortableHeader column={column}>{t('countColDate')}</SortableHeader>,
      cell: ({ row }) => (
        <span className="text-sm text-app-text-muted">
          {new Date(row.original.created_at).toLocaleDateString(locale, {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })}
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => tc('actions'),
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            router.push(`./counts/${row.original.id}`);
          }}
        >
          {t('countView')}
        </Button>
      ),
    },
  ];

  async function handleOpenCount() {
    setIsSubmitting(true);
    const result = await actionOpenStockCount(tenantId, {
      reference: reference.trim() || undefined,
    });
    setIsSubmitting(false);

    if (!result.success) {
      toast({ title: result.error, variant: 'destructive' });
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ['stock-counts', tenantId] });
    setIsNewCountOpen(false);
    setReference('');

    if (result.data) {
      router.push(`./counts/${result.data}`);
    }
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 p-4 sm:p-6 gap-4">
      <div className="shrink-0">
        <AdminPageHeader
          title={t('physicalCount')}
          actions={
            canEdit ? (
              <Button
                size="sm"
                className="min-h-[44px] sm:min-h-0"
                onClick={() => setIsNewCountOpen(true)}
              >
                <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                {t('newCount')}
              </Button>
            ) : undefined
          }
        />
      </div>

      {isError && counts.length === 0 ? (
        <div role="alert" className="flex flex-1 flex-col justify-center">
          <AdminEmptyState
            icon={Alert02Icon}
            title={tc('loadingError')}
            action={
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                {tc('retry')}
              </Button>
            }
          />
        </div>
      ) : counts.length === 0 && !isLoading ? (
        <div className="flex flex-1 flex-col justify-center">
          <AdminEmptyState
            icon={Task01Icon}
            title={t('countsEmptyTitle')}
            description={t('countsEmptyBody')}
            action={
              canEdit ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] sm:min-h-0"
                  onClick={() => setIsNewCountOpen(true)}
                >
                  <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.5} />
                  {t('newCount')}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <ResponsiveDataTable
            columns={columns}
            data={counts}
            isLoading={isLoading}
            emptyMessage={t('countsEmptyTitle')}
            onRowClick={(row) => router.push(`./counts/${row.id}`)}
            storageKey="stock-counts-sort"
            pageSize={20}
          />
        </div>
      )}

      <Dialog open={isNewCountOpen} onOpenChange={setIsNewCountOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('newCount')}</DialogTitle>
            <DialogDescription>{t('newCountDesc')}</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Row label={t('countReference')} htmlFor="count-reference">
              <Input
                id="count-reference"
                placeholder={t('countReferencePlaceholder')}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={120}
                onKeyDown={(e) => {
                  if (isEnterToSubmit(e) && !isSubmitting) {
                    void handleOpenCount();
                  }
                }}
              />
            </Row>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => {
                setIsNewCountOpen(false);
                setReference('');
              }}
              disabled={isSubmitting}
            >
              {tc('cancel')}
            </Button>
            <Button
              onClick={() => void handleOpenCount()}
              disabled={isSubmitting}
              className="min-h-[44px]"
            >
              {isSubmitting ? t('saving') : t('newCount')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
