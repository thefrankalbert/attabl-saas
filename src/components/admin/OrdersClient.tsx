'use client';

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useSessionState } from '@/hooks/useSessionState';
import { useTranslations, useFormatter } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useOrders } from '@/hooks/queries';
import { useUpdateOrderStatus } from '@/hooks/mutations';
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription';
import { useContextualShortcuts } from '@/hooks/useContextualShortcuts';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Invoice01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { useSound } from '@/contexts/SoundContext';
import { ResponsiveDataTable } from '@/components/admin/ResponsiveDataTable';
import OrderDetails from '@/components/admin/OrderDetails';
import AdminModal from '@/components/admin/AdminModal';
import type { VisibilityState } from '@tanstack/react-table';
import RoleGuard from '@/components/admin/RoleGuard';
import type { Order, CurrencyCode } from '@/types/admin.types';
import { useTenantSettings } from '@/hooks/queries/useTenantSettings';
import { fromMinorUnits } from '@/lib/utils/money';
import type { OrderStatus } from '@/lib/design-tokens';
import type { ShortcutDefinition } from '@/hooks/useKeyboardShortcuts';
import { useDevice } from '@/hooks/useDevice';
import { ListPagination } from '@/components/admin/ListPagination';
import type { ServerListPagination } from '@/lib/pagination';
import { useOrderStatusConfig } from '@/components/admin/orders/use-order-status-config';
import { useOrdersColumns } from '@/components/admin/orders/use-orders-columns';
import { useBulkDeleteOrders } from '@/components/admin/orders/use-bulk-delete-orders';
import OrdersToolbar from '@/components/admin/orders/OrdersToolbar';
import OrdersBulkActionBar from '@/components/admin/orders/OrdersBulkActionBar';
import OrdersBulkDeleteDialog from '@/components/admin/orders/OrdersBulkDeleteDialog';
import OrderMobileCard from '@/components/admin/orders/OrderMobileCard';
import AwaitingValidationPanel from '@/components/admin/orders/AwaitingValidationPanel';
import { orderDisplayLabel } from '@/components/admin/orders/order-display-label';
import { ORDERS_VIEW } from '@/lib/admin-roles';
import {
  matchesStatuses,
  mergeSearchParams,
  parseStatusParam,
  sanitizeStoredStatuses,
  serializeStatusParam,
  type OrderFilterStatus,
} from '@/lib/orders/status-filter';

interface OrdersClientProps {
  tenantId: string;
  initialOrders: Order[];
  serverListPagination?: ServerListPagination;
  /** IANA zone of the restaurant (resolveTenantTimezone), used for order times. */
  timeZone: string;
  /**
   * Debut de la journee de service, pour un poste de caisse sans
   * `reports.money` (lot 2) : la liste porte alors le filtre de sa fenetre.
   */
  cashierSince?: string;
}

export default function OrdersClient({
  tenantId,
  initialOrders,
  serverListPagination,
  timeZone,
  cashierSince,
}: OrdersClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const useServerPagination = !!serverListPagination;
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const tk = useTranslations('kitchen');
  const ts = useTranslations('shortcuts');
  const format = useFormatter();
  const { data: tenantSettings } = useTenantSettings(tenantId);
  const currency = (tenantSettings?.currency || 'XAF') as CurrencyCode;
  // Stable number formatter for SSR/CSR parity (avoids toLocaleString() hydration
  // mismatches). Order totals/tips are integer MINOR units, so convert to major
  // (identity for XAF) before formatting the bare number.
  const formatNumber = useCallback(
    (n: number) => format.number(fromMinorUnits(n, currency)),
    [format, currency],
  );

  // filteredOrders is derived via useMemo below
  // Cle v2: l'ancienne cle ('orders:statusFilter') gardait une chaine, la
  // nouvelle un tableau de statuts; la valeur relue est toujours revalidee.
  const [storedStatuses, setStoredStatuses] = useSessionState<unknown>(
    'orders:statusFilter:v2',
    [],
  );
  const statuses = useMemo(() => sanitizeStoredStatuses(storedStatuses), [storedStatuses]);
  // L'adresse GAGNE sur la memoire de session: `useSessionState` relit
  // sessionStorage apres le montage, cet effet (declare apres lui) passe donc
  // en dernier. Il se relance quand `?status=` change (lien de navigation sur
  // la page deja ouverte); un parametre absent ou invalide ne change rien.
  // Si `?status=` disparait apres avoir porte un filtre (retour arriere du
  // navigateur), on revient a "Toutes".
  const statusParam = searchParams.get('status');
  const urlHadFilter = useRef(false);
  useEffect(() => {
    const fromUrl = parseStatusParam(statusParam);
    if (fromUrl) setStoredStatuses(fromUrl);
    else if (urlHadFilter.current) setStoredStatuses([]);
    urlHadFilter.current = fromUrl !== null;
  }, [statusParam, setStoredStatuses]);
  const [search, setSearch] = useSessionState('orders:search', '');
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [clientPage, setClientPage] = useState(0);
  const PAGE_SIZE = serverListPagination?.pageSize ?? 50;
  const page = useServerPagination
    ? Math.max(
        0,
        Math.min(
          serverListPagination.page - 1,
          Math.ceil(serverListPagination.total / PAGE_SIZE) - 1,
        ),
      )
    : clientPage;

  const handleOrdersPageChange = useCallback(
    (pageIndex: number) => {
      if (useServerPagination) {
        // Part des parametres courants: changer de page garde ?status=.
        const qs = mergeSearchParams(searchParams, {
          page: pageIndex > 0 ? String(pageIndex + 1) : undefined,
        });
        router.push(qs ? `${pathname}?${qs}` : pathname);
        return;
      }
      setClientPage(pageIndex);
    },
    [useServerPagination, router, pathname, searchParams],
  );

  // Le filtre est applique en memoire sur la page chargee: l'adresse est mise a
  // jour par l'historique du navigateur, sans navigation (pas de requete
  // serveur, la page reste). Premier argument `null` obligatoire: Next ignore
  // un etat qui porte deja sa marque interne et ne synchronise alors pas
  // useSearchParams.
  const handleStatusesChange = useCallback(
    (next: OrderFilterStatus[]) => {
      setStoredStatuses(next);
      const qs = mergeSearchParams(window.location.search, {
        status: serializeStatusParam(next),
      });
      window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
    },
    [setStoredStatuses, pathname],
  );

  const { play: playNotification } = useSound();

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const updateOrderStatus = useUpdateOrderStatus(tenantId);

  // TanStack Query for orders - use || to handle empty arrays from persistent cache
  const { data: queryOrders } = useOrders(tenantId, undefined, page, PAGE_SIZE, cashierSince);
  const orders = useMemo(
    () => (queryOrders?.length ? queryOrders : page === 0 ? initialOrders : []),
    [queryOrders, page, initialOrders],
  );

  // Realtime subscription via shared hook
  useRealtimeSubscription<Record<string, unknown>>({
    channelName: `orders_admin_${tenantId}`,
    table: 'orders',
    filter: `tenant_id=eq.${tenantId}`,
    onInsert: (record) => {
      playNotification();
      toast({
        // S2: une commande qui attend un serveur se valide ici, pas en cuisine.
        title:
          record.awaiting_validation === true ? t('awaitingValidationAlert') : t('newOrderAlert'),
        description: `Table ${String(record.table_number ?? '')}`,
      });
    },
    onChange: () => {
      queryClient.invalidateQueries({ queryKey: ['orders', tenantId] });
    },
  });

  // -- Contextual keyboard shortcuts --
  const shortcuts = useMemo<ShortcutDefinition[]>(
    () => [
      {
        id: 'orders-filter',
        label: ts('toggleFilters'),
        section: 'contextual',
        keys: ['f'],
        action: () => {
          const searchInput = document.querySelector<HTMLInputElement>('[data-search-input]');
          if (searchInput) {
            searchInput.focus();
          }
        },
      },
    ],
    [ts],
  );
  useContextualShortcuts(shortcuts);

  // Filtering logic (derived state via useMemo)
  const filteredOrders = useMemo(() => {
    let result = orders;

    // Status filter (puces combinables, vide = toutes)
    if (statuses.length > 0) {
      result = result.filter((o) => matchesStatuses(o.status, statuses));
    }

    // Search filter (debounced)
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      result = result.filter(
        (o) => (o.table_number ?? '').toLowerCase().includes(q) || o.id.includes(q),
      );
    }

    return result;
  }, [orders, statuses, debouncedSearch]);

  // La fenetre de detail montre la commande TELLE QUE LA LISTE LA CONNAIT
  // (requete `orders`, rafraichie par le temps reel et par onUpdate), pas la
  // copie prise au clic: apres une annulation, un encaissement ou un changement
  // de statut fait dans la fenetre, elle affichait encore l'ancien etat
  // (verification visuelle du lot A, D2). La copie ne sert que si la commande
  // n'est plus dans la page chargee.
  const shownOrder = useMemo(
    () => (selectedOrder ? (orders.find((o) => o.id === selectedOrder.id) ?? selectedOrder) : null),
    [orders, selectedOrder],
  );

  const getStatusConfig = useOrderStatusConfig();

  const handleStatusChange = useCallback(
    (orderId: string, newStatus: OrderStatus) => {
      updateOrderStatus.mutate({ orderId, status: newStatus });
    },
    [updateOrderStatus],
  );

  // TanStack Table column definitions
  const columns = useOrdersColumns({
    selectedIds,
    setSelectedIds,
    filteredOrders,
    setSelectedOrder,
    getStatusConfig,
    formatNumber,
    handleStatusChange,
    timeZone,
  });

  const { handleBulkDelete, isDeleting } = useBulkDeleteOrders({
    tenantId,
    selectedIds,
    setSelectedIds,
    setShowDeleteConfirm,
  });

  // Hide less important columns on tablet portrait to prevent horizontal scroll
  const { isTablet } = useDevice();
  const columnVisibility = useMemo<VisibilityState>(
    () => (isTablet ? { select: false } : { select: true }),
    [isTablet],
  );

  return (
    <RoleGuard permission={ORDERS_VIEW}>
      <div className="h-full flex flex-col overflow-hidden">
        <h1 className="sr-only">{t('title')}</h1>
        <OrdersToolbar
          search={search}
          setSearch={setSearch}
          statuses={statuses}
          onStatusesChange={handleStatusesChange}
        />

        {cashierSince && (
          // Poste de caisse : la liste est bornee, on le dit (pas une liste
          // amputee sans explication).
          <p className="px-1 pb-2 text-xs text-app-text-muted">{t('cashierWindowNotice')}</p>
        )}

        <AwaitingValidationPanel
          tenantId={tenantId}
          onOpen={setSelectedOrder}
          onValidated={() => queryClient.invalidateQueries({ queryKey: ['orders', tenantId] })}
        />

        <OrdersBulkActionBar
          selectedIds={selectedIds}
          orders={orders}
          getStatusConfig={getStatusConfig}
          handleStatusChange={handleStatusChange}
          setSelectedIds={setSelectedIds}
          setShowDeleteConfirm={setShowDeleteConfirm}
        />

        <OrdersBulkDeleteDialog
          open={showDeleteConfirm}
          onOpenChange={setShowDeleteConfirm}
          selectedCount={selectedIds.size}
          isDeleting={isDeleting}
          onConfirm={handleBulkDelete}
        />

        {/* Orders Table / Cards */}
        {/* tabIndex: la zone defile seule; au clavier elle doit pouvoir prendre le
            focus pour defiler (axe: scrollable-region-focusable). */}
        <div
          className="flex-1 min-h-0 overflow-y-auto scrollbar-hide mt-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          tabIndex={0}
          role="region"
          aria-label={t('title')}
        >
          {orders.length === 0 ? (
            <AdminEmptyState
              icon={Invoice01Icon}
              title={t('noOrdersTitle')}
              description={t('noOrdersDesc')}
            />
          ) : filteredOrders.length === 0 ? (
            <AdminEmptyState
              icon={Search01Icon}
              title={t('noOrdersMatchTitle')}
              description={t('noOrdersMatchDesc')}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    handleStatusesChange([]);
                  }}
                >
                  {t('clearFiltersAction')}
                </Button>
              }
            />
          ) : (
            <ResponsiveDataTable
              columns={columns}
              data={filteredOrders}
              onRowClick={(order) => setSelectedOrder(order)}
              storageKey="orders"
              columnVisibility={columnVisibility}
              mobileConfig={{
                renderCard: (order) => (
                  <OrderMobileCard
                    order={order}
                    getStatusConfig={getStatusConfig}
                    formatNumber={formatNumber}
                    handleStatusChange={handleStatusChange}
                    timeZone={timeZone}
                  />
                ),
              }}
            />
          )}
        </div>

        {useServerPagination && serverListPagination ? (
          <ListPagination
            page={page}
            pageSize={PAGE_SIZE}
            totalCount={serverListPagination.total}
            onPageChange={handleOrdersPageChange}
            // Le tableau a deja son cadre : ni second trait ni bandeau dessous.
            className="border-t-0 bg-transparent px-0"
          />
        ) : (
          <div className="flex items-center justify-center gap-2 py-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleOrdersPageChange(Math.max(0, page - 1))}
              disabled={page === 0}
            >
              {tc('previous') || 'Précédent'}
            </Button>
            <span className="text-xs text-app-text-muted">
              {t('pageOf', { page: page + 1 }) || `Page ${page + 1}`}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleOrdersPageChange(page + 1)}
              disabled={orders.length < PAGE_SIZE}
            >
              {tc('next') || 'Suivant'}
            </Button>
          </div>
        )}

        {/* Detail Modal */}
        <AdminModal
          isOpen={!!shownOrder}
          onClose={() => setSelectedOrder(null)}
          title={shownOrder ? `${tk('ticketOrder')} ${orderDisplayLabel(shownOrder)}` : ''}
          size="lg"
        >
          {shownOrder && (
            <OrderDetails
              order={shownOrder}
              onClose={() => setSelectedOrder(null)}
              // Recharge la liste, donc la commande affichee (shownOrder), sans
              // attendre le temps reel, qui peut manquer (connexion coupee).
              onUpdate={() => {
                queryClient.invalidateQueries({ queryKey: ['orders', tenantId] });
              }}
              tenant={tenantSettings as Partial<import('@/types/admin.types').Tenant> | undefined}
              currency={(tenantSettings?.currency || 'XAF') as CurrencyCode}
            />
          )}
        </AdminModal>
      </div>
    </RoleGuard>
  );
}
