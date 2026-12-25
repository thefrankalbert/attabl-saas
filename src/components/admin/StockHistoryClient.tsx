'use client';

import { useState, useMemo, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { useSessionState } from '@/hooks/useSessionState';
import { useTranslations, useLocale, useTimeZone } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, Search01Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { ListRowsSkeleton } from '@/components/admin/skeletons/ListRowsSkeleton';
import { useStockMovements } from '@/hooks/queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import type { MovementType } from '@/types/inventory.types';
import RoleGuard from '@/components/admin/RoleGuard';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import {
  StockHistoryEmpty,
  StockHistoryNoResults,
} from '@/components/admin/StockHistoryEmptyState';
import StaffStockReportDialog from '@/components/admin/StaffStockReportDialog';
import { useStockHistoryColumns } from '@/components/admin/stock-history/useStockHistoryColumns';
import StockHistoryMobileCard from '@/components/admin/stock-history/StockHistoryMobileCard';
import StockHistoryFilters from '@/components/admin/stock-history/StockHistoryFilters';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import StockHistoryStats from '@/components/admin/stock-history/StockHistoryStats';

// --- Component ------------------------------------------

interface StockHistoryClientProps {
  tenantId: string;
}

export default function StockHistoryClient({ tenantId }: StockHistoryClientProps) {
  const t = useTranslations('stockHistory');
  const tc = useTranslations('common');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const pathname = usePathname();
  const inventoryHref = pathname.replace(/\/stock-history.*$/, '/inventory');

  const [staffReportOpen, setStaffReportOpen] = useState(false);

  const movementFilters = useMemo<{ value: MovementType; label: string }[]>(
    () => [
      { value: 'order_destock', label: t('filterOrders') },
      { value: 'order_restock', label: t('filterRestock') },
      { value: 'manual_add', label: t('filterAdditions') },
      { value: 'manual_remove', label: t('filterWithdrawals') },
      { value: 'adjustment', label: t('filterAdjustments') },
      { value: 'opening', label: t('filterOpening') },
      { value: 'physical_count', label: t('filterPhysicalCount') },
      { value: 'loss', label: t('filterLoss') },
    ],
    [t],
  );

  const [searchQuery, setSearchQuery] = useSessionState('stockHistory:searchQuery', '');
  // Types combinables; liste vide = tous les mouvements.
  const [filterTypes, setFilterTypes] = useSessionState<MovementType[]>(
    'stockHistory:filterTypes',
    [],
  );

  const {
    data: movements = [],
    isLoading: loading,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useStockMovements(tenantId);

  const filtered = useMemo(
    () =>
      movements.filter((m) => {
        const matchesType = filterTypes.length === 0 || filterTypes.includes(m.movement_type);
        const matchesSearch =
          !searchQuery ||
          m.ingredient?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          m.notes?.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesType && matchesSearch;
      }),
    [movements, filterTypes, searchQuery],
  );

  const stats = useMemo(() => {
    // Round accumulated sums to kg precision - summing floats (0.1 + 0.05 + ...)
    // otherwise surfaces artifacts like -62.10999999999998 in the UI.
    const round3 = (n: number) => Math.round(n * 1000) / 1000;
    const additions = round3(
      filtered.filter((m) => m.quantity > 0).reduce((s, m) => s + m.quantity, 0),
    );
    const removals = round3(
      filtered.filter((m) => m.quantity < 0).reduce((s, m) => s + Math.abs(m.quantity), 0),
    );
    const uniqueIngredients = new Set(filtered.map((m) => m.ingredient?.name).filter(Boolean)).size;
    return { additions, removals, uniqueIngredients };
  }, [filtered]);

  const formatDate = useCallback(
    (dateStr: string) =>
      new Date(dateStr).toLocaleDateString(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
      }),
    [locale, timeZone],
  );

  const formatDateShort = useCallback(
    (dateStr: string) =>
      new Date(dateStr).toLocaleDateString(locale, { day: '2-digit', month: 'short', timeZone }),
    [locale, timeZone],
  );

  const formatTime = useCallback(
    (dateStr: string) =>
      new Date(dateStr).toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
      }),
    [locale, timeZone],
  );

  const columns = useStockHistoryColumns({ locale, formatDateShort, formatTime });

  return (
    <RoleGuard permission="inventory.view">
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
        {/* -- Header row -- */}
        <div className="shrink-0 space-y-4">
          <AdminPageHeader
            title={t('title')}
            actions={
              <>
                <div className="relative w-full shrink-0 md:w-auto md:min-w-48 md:max-w-xs">
                  <HugeiconsIcon
                    icon={Search01Icon}
                    size={16}
                    strokeWidth={1.5}
                    className="absolute left-2.5 top-2.5 text-app-text-muted"
                  />
                  <Input
                    placeholder={t('searchPlaceholder')}
                    aria-label={t('searchPlaceholder')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <StockHistoryFilters
                  filters={movementFilters}
                  filterTypes={filterTypes}
                  onChange={setFilterTypes}
                  ariaLabel={t('filterByType')}
                  clearLabel={t('clearFilters')}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto shrink-0"
                  onClick={() => setStaffReportOpen(true)}
                  aria-label={t('staffReportCta')}
                >
                  <HugeiconsIcon icon={UserGroupIcon} size={16} strokeWidth={1.5} />
                  <span className="hidden md:inline">{t('staffReportCta')}</span>
                </Button>
              </>
            }
          />

          {/* -- Quick stats strip -- */}
          <StockHistoryStats stats={stats} />
        </div>

        {/* -- Data area -- */}
        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-4">
          {loading ? (
            <ListRowsSkeleton />
          ) : error ? (
            <div role="alert">
              <AdminEmptyState
                icon={Alert02Icon}
                title={t('loadingError')}
                action={
                  <Button variant="outline" size="sm" onClick={() => refetch()}>
                    {tc('retry')}
                  </Button>
                }
              />
            </div>
          ) : filtered.length === 0 ? (
            movements.length === 0 ? (
              <StockHistoryEmpty inventoryHref={inventoryHref} />
            ) : (
              <StockHistoryNoResults
                onClear={() => {
                  setFilterTypes([]);
                  setSearchQuery('');
                }}
              />
            )
          ) : (
            <>
              <ResponsiveDataTable
                columns={columns}
                data={filtered}
                emptyMessage={t('noMovements')}
                storageKey="stockHistory"
                cardsBelowXl
                mobileConfig={{
                  renderCard: (movement) => (
                    <StockHistoryMobileCard movement={movement} formatDate={formatDate} />
                  ),
                }}
              />
              {hasNextPage && (
                <div className="flex justify-center pt-4">
                  <Button
                    variant="outline"
                    onClick={() => fetchNextPage()}
                    disabled={isFetchingNextPage}
                  >
                    {isFetchingNextPage ? tc('loading') : tc('loadMore')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <StaffStockReportDialog
        tenantId={tenantId}
        open={staffReportOpen}
        onOpenChange={setStaffReportOpen}
      />
    </RoleGuard>
  );
}
