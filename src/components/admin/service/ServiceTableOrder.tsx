'use client';

import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDataTransferHorizontalIcon,
  DoorOpenIcon,
  ServingFoodIcon,
} from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/components/ui/use-toast';
import { usePermissions } from '@/hooks/usePermissions';
import { formatAmountMinor } from '@/lib/utils/money';
import { actionReleaseTable } from '@/app/actions/table-release';
import { ReassignTableDialog, type ReassignFreeTable } from './ReassignTableDialog';
import { formatTimeHHMM } from './service-status';
import type { ServiceTableVM } from './service.types';
import type { Order } from '@/types/admin.types';

export interface ServiceTableOrderLabels {
  orderEmpty: string;
  orderOpened: string;
  orderTotal: string;
  moveTableBtn: string;
  freeTableBtn: string;
  freeTableSuccess: string;
  reassignTitle: string;
  reassignDescription: string;
  reassignPlaceholder: string;
  reassignNoFreeTables: string;
  reassignConfirm: string;
  reassignCancel: string;
  reassignMoving: string;
  reassignSuccess: string;
  reassignError: string;
}

interface Props {
  vm: ServiceTableVM;
  currentOrder: Order | null;
  /** Devise du tenant. Les montants des lignes sont en unites MINEURES. */
  currency: string;
  /** Tables with no open session - the valid destinations for a reassign. */
  freeTables: ReassignFreeTable[];
  /** Called after a successful reassign or release so the parent can refresh. */
  onReassigned: () => void;
  labels: ServiceTableOrderLabels;
}

/** Commande en cours de la table: lignes, total, deplacer vers une table libre, liberer la table. */
export function ServiceTableOrder({
  vm,
  currentOrder,
  currency,
  freeTables,
  onReassigned,
  labels,
}: Props) {
  const { toast } = useToast();
  const [reassignOpen, setReassignOpen] = useState(false);
  const [freeing, setFreeing] = useState(false);
  // Freeing a table is a floor gesture (waiter, cashier): same check as the
  // server action (`orders.take`: prendre une commande), not the assignment gate.
  const canFreeTable = usePermissions().can('orders.take');
  const { table, status } = vm;

  const items = currentOrder?.items ?? [];
  const orderTotal = items.reduce((sum, it) => sum + (it.price ?? 0) * (it.quantity ?? 0), 0);

  async function handleFreeTable() {
    setFreeing(true);
    try {
      const res = await actionReleaseTable(table.table_number, table.display_name);
      if (res.success) {
        toast({ title: labels.freeTableSuccess });
        onReassigned();
      } else {
        toast({ title: res.error, variant: 'destructive' });
      }
    } catch {
      toast({ title: labels.reassignError, variant: 'destructive' });
    } finally {
      setFreeing(false);
    }
  }

  return (
    <div className="space-y-3">
      {currentOrder ? (
        <>
          <div className="flex items-center justify-between gap-2 text-sm text-app-text-muted">
            <span>
              {labels.orderOpened} {formatTimeHHMM(currentOrder.created_at)}
            </span>
            {currentOrder.order_number && <span>{currentOrder.order_number}</span>}
          </div>
          <Card className="shadow-none">
            <ul>
              {items.map((item, idx) => (
                <li key={item.id ?? idx}>
                  {idx > 0 && <Separator />}
                  <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate text-app-text">
                      <span className="text-app-text-muted">x{item.quantity}</span> {item.name}
                    </span>
                    <span className="tabular-nums text-app-text">
                      {formatAmountMinor(item.price * item.quantity, currency)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <div className="flex items-center justify-between px-1 text-sm">
            <span className="text-app-text-muted">{labels.orderTotal}</span>
            <span className="font-semibold tabular-nums text-app-text">
              {formatAmountMinor(orderTotal, currency)}
            </span>
          </div>
          {currentOrder.service_type === 'dine_in' && (
            <Button variant="outline" className="h-11 w-full" onClick={() => setReassignOpen(true)}>
              <HugeiconsIcon icon={ArrowDataTransferHorizontalIcon} size={16} strokeWidth={1.5} />
              {labels.moveTableBtn}
            </Button>
          )}
          <ReassignTableDialog
            open={reassignOpen}
            onOpenChange={setReassignOpen}
            orderId={currentOrder.id}
            freeTables={freeTables}
            onReassigned={onReassigned}
            toast={toast}
            labels={{
              title: labels.reassignTitle,
              description: labels.reassignDescription,
              placeholder: labels.reassignPlaceholder,
              noFreeTables: labels.reassignNoFreeTables,
              confirm: labels.reassignConfirm,
              cancel: labels.reassignCancel,
              moving: labels.reassignMoving,
              success: labels.reassignSuccess,
              error: labels.reassignError,
            }}
          />
        </>
      ) : (
        <AdminEmptyState icon={ServingFoodIcon} title={labels.orderEmpty} compact />
      )}
      {/* Guests left: free the table (refused while money is still due). */}
      {status === 'occupied' && canFreeTable && (
        <Button
          variant="outline"
          className="h-11 w-full"
          disabled={freeing}
          onClick={handleFreeTable}
        >
          <HugeiconsIcon icon={DoorOpenIcon} size={16} strokeWidth={1.5} />
          {labels.freeTableBtn}
        </Button>
      )}
    </div>
  );
}
