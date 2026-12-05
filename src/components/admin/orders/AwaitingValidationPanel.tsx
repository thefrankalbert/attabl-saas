'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon, ShieldQuestionMarkIcon, Tick02Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { actionValidateQrOrder } from '@/app/actions/qr-orders';
import { usePermissions } from '@/hooks/usePermissions';
import { useAwaitingValidationOrders } from '@/hooks/queries/useAwaitingValidationOrders';
import type { Order } from '@/types/admin.types';
import { orderDisplayLabel } from './order-display-label';

interface AwaitingValidationPanelProps {
  tenantId: string;
  onOpen: (order: Order) => void;
  onValidated: () => void;
}

/**
 * D5 (audit 2026-12-03): QR orders waiting for a waiter. The kitchen does not
 * see them until "Valider". Opening one gives the usual details (cancel a
 * prank order there). Renders nothing when nothing waits.
 */
export default function AwaitingValidationPanel({
  tenantId,
  onOpen,
  onValidated,
}: AwaitingValidationPanelProps) {
  const t = useTranslations('orders');
  const { toast } = useToast();
  const canValidate = usePermissions().can('orders.take');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Requete dediee : toutes les commandes a valider, pas seulement la page.
  const { data: waiting = [] } = useAwaitingValidationOrders(tenantId);
  if (waiting.length === 0) return null;

  const validate = async (order: Order) => {
    setBusyId(order.id);
    const res = await actionValidateQrOrder(tenantId, order.id);
    setBusyId(null);
    if (!res.success) {
      toast({ title: t('validateError'), description: res.error, variant: 'destructive' });
      return;
    }
    toast({ title: t('validateSuccess') });
    onValidated();
  };

  return (
    <section
      id="a-valider"
      aria-label={t('awaitingValidationTitle', { count: waiting.length })}
      className="mt-3 rounded-xl border border-status-warning bg-status-warning-bg p-3"
    >
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-app-text">
        <HugeiconsIcon
          size={16}
          icon={ShieldQuestionMarkIcon}
          strokeWidth={1.5}
          className="shrink-0 text-status-warning"
        />
        {t('awaitingValidationTitle', { count: waiting.length })}
      </p>
      <ul className="space-y-2">
        {waiting.map((order) => (
          <li
            key={order.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-app-card px-3 py-2"
          >
            <Button
              type="button"
              variant="link"
              className="h-auto min-h-[44px] min-w-0 p-0 text-left text-sm text-app-text"
              onClick={() => onOpen(order)}
            >
              <span className="truncate">
                {orderDisplayLabel(order)}
                {order.table_number
                  ? ` - ${t('awaitingTable', { table: order.table_number })}`
                  : ''}
              </span>
            </Button>
            {canValidate && (
              <Button
                type="button"
                size="sm"
                className="min-h-[44px]"
                disabled={busyId === order.id}
                onClick={() => validate(order)}
              >
                {busyId === order.id ? (
                  <HugeiconsIcon
                    size={16}
                    icon={Loading03Icon}
                    strokeWidth={1.5}
                    className="animate-spin"
                  />
                ) : (
                  <HugeiconsIcon size={16} icon={Tick02Icon} strokeWidth={1.5} />
                )}
                {t('validateOrder')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
