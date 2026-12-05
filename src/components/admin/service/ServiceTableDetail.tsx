'use client';

import { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDataTransferHorizontalIcon,
  Cancel01Icon,
  Clock01Icon,
  DoorOpenIcon,
  Location01Icon,
  ServingFoodIcon,
  UserGroupIcon,
  UserIcon,
} from '@hugeicons/core-free-icons';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { useCanManageFloor, usePermissions } from '@/hooks/usePermissions';
import { formatAmountMinor } from '@/lib/utils/money';
import { formatInitials, formatTimeHHMM } from './service-status';
import { ReassignTableDialog, type ReassignFreeTable } from './ReassignTableDialog';
import { actionReleaseTable } from '@/app/actions/table-release';
import type { ServiceServerVM, ServiceTableStatus, ServiceTableVM } from './service.types';
import type { Order } from '@/types/admin.types';

interface Props {
  vm: ServiceTableVM | null;
  servers: ServiceServerVM[];
  currentOrder: Order | null;
  /** Devise du tenant. Les montants des lignes sont en unites MINEURES. */
  currency: string;
  /** Tables with no open session - the valid destinations for a reassign. */
  freeTables: ReassignFreeTable[];
  onClose: () => void;
  onAssignServer: (tableId: string, serverId: string) => void;
  onRelease: (assignmentId: string) => void;
  /** Called after a successful table reassign so the parent can refresh. */
  onReassigned: () => void;
  labels: {
    closeAria: string;
    tableLabel: string;
    seatsLabel: string;
    statusFree: string;
    statusOccupied: string;
    infoSection: string;
    roomLabel: string;
    seatsRow: string;
    arrivalRow: string;
    assignedServerSection: string;
    noServerAssigned: string;
    selectServer: string;
    releaseBtn: string;
    currentOrderSection: string;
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
    postesName: (postes: readonly string[] | undefined) => string;
  };
}

const STATUSES: Array<{ key: ServiceTableStatus; dotClass: string }> = [
  { key: 'free', dotClass: 'bg-status-success' },
  { key: 'occupied', dotClass: 'bg-status-info' },
];

export function ServiceTableDetail({
  vm,
  servers,
  currentOrder,
  currency,
  freeTables,
  onClose,
  onAssignServer,
  onRelease,
  onReassigned,
  labels,
}: Props) {
  const { toast } = useToast();
  const [reassignOpen, setReassignOpen] = useState(false);
  const [freeing, setFreeing] = useState(false);
  const canAssign = useCanManageFloor();
  // Freeing a table is a floor gesture (waiter, cashier): same check as the
  // server action (`orders.take`: prendre une commande), not the assignment gate.
  const canFreeTable = usePermissions().can('orders.take');

  useEffect(() => {
    if (!vm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [vm, onClose]);

  if (!vm) return null;

  const { table, zone, status, assignment } = vm;
  const assignedServer = assignment
    ? servers.find((s) => s.server.id === assignment.server_id)
    : undefined;

  const statusLabelMap: Record<ServiceTableStatus, string> = {
    free: labels.statusFree,
    occupied: labels.statusOccupied,
    reserved: labels.statusOccupied,
    cleaning: labels.statusOccupied,
  };

  const orderTotal = currentOrder
    ? (currentOrder.items ?? []).reduce((sum, it) => sum + (it.price ?? 0) * (it.quantity ?? 0), 0)
    : 0;

  return (
    <>
      <div
        role="presentation"
        aria-hidden
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/50 animate-in fade-in duration-150"
      />
      <div
        role="dialog"
        aria-modal
        aria-labelledby="service-table-detail-title"
        className={cn(
          'fixed inset-y-0 right-0 z-[51] flex w-full max-w-[440px] flex-col',
          'border-l border-app-border bg-app-card',
          'animate-in slide-in-from-right duration-200',
        )}
      >
        <div className="border-b border-app-border/50 p-[18px]">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="text-[10px] font-semibold uppercase tracking-[1.2px] text-app-text-muted">
              {zone?.name ?? '-'}
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              aria-label={labels.closeAria}
              className="h-7 w-7 grid place-items-center rounded border border-app-border text-app-text-secondary hover:bg-app-hover hover:text-app-text p-0"
            >
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="h-3 w-3" />
            </Button>
          </div>
          <div id="service-table-detail-title" className="flex items-baseline gap-2.5">
            <span className="font-mono text-[22px] font-medium tracking-tight text-app-text">
              {labels.tableLabel} {table.display_name || table.table_number}
            </span>
          </div>
          {/* Proprietes de la table en pastilles: places, zone, serveur, ouverte depuis. */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Badge variant="outline" className="gap-1.5 font-normal">
              <HugeiconsIcon icon={UserGroupIcon} size={14} strokeWidth={1.5} />
              {table.capacity} {labels.seatsLabel}
            </Badge>
            {zone?.name && (
              <Badge variant="outline" className="gap-1.5 font-normal">
                <HugeiconsIcon icon={Location01Icon} size={14} strokeWidth={1.5} />
                {zone.name}
              </Badge>
            )}
            {assignedServer && (
              <Badge variant="outline" className="min-w-0 max-w-full gap-1.5 font-normal">
                <HugeiconsIcon icon={UserIcon} size={14} strokeWidth={1.5} />
                <span className="truncate">{assignedServer.server.full_name ?? '-'}</span>
              </Badge>
            )}
            {assignment && (
              <Badge variant="outline" className="gap-1.5 font-normal">
                <HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.5} />
                {labels.arrivalRow} {formatTimeHHMM(assignment.started_at)}
              </Badge>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <span
                key={s.key}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-[11px] font-medium',
                  status === s.key
                    ? 'border-app-border bg-app-elevated text-app-text'
                    : 'border-app-border text-app-text-muted opacity-60',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', s.dotClass)} />
                {statusLabelMap[s.key]}
              </span>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-[18px]">
          <Section title={labels.infoSection}>
            <FieldRow label={labels.roomLabel} value={zone?.name ?? '-'} />
            <FieldRow label={labels.seatsRow} value={String(table.capacity)} />
            <FieldRow label={labels.statusFree} value={statusLabelMap[status]} />
            {assignment && (
              <FieldRow label={labels.arrivalRow} value={formatTimeHHMM(assignment.started_at)} />
            )}
          </Section>

          <Section title={labels.assignedServerSection}>
            {assignedServer ? (
              <div className="flex items-center gap-2.5 rounded border border-app-border bg-app-elevated p-2.5">
                <div className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-app-border bg-app-bg text-[11px] font-semibold text-app-text-secondary">
                  {formatInitials(assignedServer.server.full_name)}
                  <span className="absolute -right-0.5 -bottom-0.5 h-[9px] w-[9px] rounded-full border-2 border-app-elevated bg-status-info" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-app-text">
                    {assignedServer.server.full_name ?? '-'}
                  </div>
                  <div className="text-[10px] text-app-text-muted">
                    {labels.postesName(assignedServer.server.postes)}
                  </div>
                </div>
                {assignment && canAssign && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onRelease(assignment.id)}
                    className="h-7 text-[11px] text-status-error hover:bg-status-error/10 hover:text-status-error"
                  >
                    {labels.releaseBtn}
                  </Button>
                )}
              </div>
            ) : (
              <>
                <AdminEmptyState
                  icon={UserIcon}
                  title={labels.noServerAssigned}
                  compact
                  className="mb-2"
                />
                {canAssign && (
                  <Select onValueChange={(val) => onAssignServer(table.id, val)}>
                    <SelectTrigger aria-label={labels.selectServer} className="h-9 text-xs">
                      <SelectValue placeholder={labels.selectServer} />
                    </SelectTrigger>
                    <SelectContent>
                      {servers
                        .filter((s) => s.status !== 'break')
                        .map((s) => (
                          <SelectItem key={s.server.id} value={s.server.id}>
                            {s.server.full_name ?? '-'}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </>
            )}
          </Section>

          <Section title={labels.currentOrderSection}>
            {currentOrder ? (
              <>
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-app-text-muted">
                  <span>
                    {labels.orderOpened} {formatTimeHHMM(currentOrder.created_at)}
                  </span>
                  {currentOrder.order_number && (
                    <span className="font-mono text-[10px] text-app-text-muted">
                      {currentOrder.order_number}
                    </span>
                  )}
                </div>
                <div className="rounded border border-app-border bg-app-elevated">
                  {(currentOrder.items ?? []).map((item, idx) => (
                    <div
                      key={item.id ?? idx}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] not-first:border-t not-first:border-app-border/60"
                    >
                      <div className="min-w-0 flex-1 truncate text-app-text">
                        <span className="font-mono text-app-text-muted">x{item.quantity}</span>{' '}
                        {item.name}
                      </div>
                      <span className="font-mono text-app-text">
                        {formatAmountMinor(item.price * item.quantity, currency)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center justify-between rounded bg-app-elevated px-3 py-2 text-xs">
                  <span className="text-app-text-muted">{labels.orderTotal}</span>
                  <span className="font-mono font-semibold text-app-text">
                    {formatAmountMinor(orderTotal, currency)}
                  </span>
                </div>
                {currentOrder.service_type === 'dine_in' && (
                  <Button
                    variant="outline"
                    className="mt-2 w-full gap-2"
                    onClick={() => setReassignOpen(true)}
                  >
                    <HugeiconsIcon
                      icon={ArrowDataTransferHorizontalIcon}
                      strokeWidth={1.5}
                      className="h-3.5 w-3.5"
                    />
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
                className="mt-2 w-full gap-2 min-h-[44px]"
                disabled={freeing}
                onClick={async () => {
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
                }}
              >
                <HugeiconsIcon icon={DoorOpenIcon} strokeWidth={1.5} className="h-3.5 w-3.5" />
                {labels.freeTableBtn}
              </Button>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 last:mb-0">
      <h3 className="mb-2.5 text-[10px] font-semibold uppercase tracking-[1.2px] text-app-text-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-app-border/30 py-1.5 text-[11px] last:border-0">
      <span className="text-app-text-muted">{label}</span>
      <span className="font-medium text-app-text">{value}</span>
    </div>
  );
}
