'use client';

import type { Dispatch, SetStateAction } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon, Cancel01Icon, Delete02Icon } from '@hugeicons/core-free-icons';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import type { Order } from '@/types/admin.types';
import type { OrderStatus } from '@/lib/design-tokens';
import type { GetOrderStatusConfig } from './use-order-status-config';
import { usePermissions } from '@/hooks/usePermissions';
import { ORDERS_ADVANCE } from '@/lib/admin-roles';

interface OrdersBulkActionBarProps {
  selectedIds: Set<string>;
  orders: Order[];
  getStatusConfig: GetOrderStatusConfig;
  handleStatusChange: (orderId: string, newStatus: OrderStatus) => void;
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  setShowDeleteConfirm: Dispatch<SetStateAction<boolean>>;
}

/** Bulk action bar - inline above the orders table. */
export default function OrdersBulkActionBar({
  selectedIds,
  orders,
  getStatusConfig,
  handleStatusChange,
  setSelectedIds,
  setShowDeleteConfirm,
}: OrdersBulkActionBarProps) {
  const t = useTranslations('orders');
  const tc = useTranslations('common');
  const { toast } = useToast();
  // Memes regles que le serveur ET la base: avancer = prendre ou suivre une
  // commande; supprimer = "Annuler" en entier, jamais par code (lot 3, F.5 :
  // actionDeleteOrders, RLS DELETE).
  const { can } = usePermissions();
  const canAdvance = can(ORDERS_ADVANCE);
  const canDelete = can('orders.cancel');

  return (
    <div
      className={cn(
        'flex items-center gap-2 h-8 mt-3 transition-opacity duration-150',
        selectedIds.size > 0 ? 'opacity-100' : 'opacity-0 pointer-events-none',
      )}
    >
      <span className="text-xs font-medium text-app-text tabular-nums">
        {t('selected', { count: selectedIds.size })}
      </span>
      <div className="w-px h-4 bg-app-border" />
      {canAdvance && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={tc('aria.next')}
          onClick={() => {
            const ids = Array.from(selectedIds);
            const selectedOrders = ids
              .map((id) => orders.find((o) => o.id === id))
              .filter(Boolean) as Order[];

            // Filter out orders that can't be advanced (already delivered/cancelled,
            // or still waiting for a waiter's validation: D5).
            const eligibleOrders = selectedOrders.filter(
              (o) => o.status !== 'delivered' && o.status !== 'cancelled' && !o.awaiting_validation,
            );
            if (eligibleOrders.length === 0) {
              toast({
                title: t('noEligibleOrders') || 'Aucune commande eligible',
                variant: 'destructive',
              });
              return;
            }
            if (eligibleOrders.length < selectedOrders.length) {
              toast({
                title:
                  t('someOrdersSkipped', {
                    count: selectedOrders.length - eligibleOrders.length,
                  }) ||
                  `${selectedOrders.length - eligibleOrders.length} commande(s) non-eligible(s) ignoree(s)`,
              });
            }

            eligibleOrders.forEach((order) => {
              const config = getStatusConfig(order.status);
              if (config.nextStatus) {
                handleStatusChange(order.id, config.nextStatus);
              }
            });
            setSelectedIds(new Set());
          }}
          title={t('advanceStatus')}
          className="h-8 w-8 text-accent hover:bg-accent-muted"
        >
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="w-4 h-4" />
        </Button>
      )}
      {canDelete && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={tc('delete')}
          onClick={() => setShowDeleteConfirm(true)}
          title={tc('delete')}
          className="h-8 w-8 text-[var(--destructive)] hover:bg-[var(--accent)]"
        >
          <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} className="w-4 h-4" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={tc('cancelSelection')}
        onClick={() => {
          setSelectedIds(new Set());
        }}
        title={tc('cancel')}
        className="h-8 w-8 text-app-text-muted"
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="w-4 h-4" />
      </Button>
    </div>
  );
}
