'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Clock01Icon, Location01Icon, UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useCanManageFloor } from '@/hooks/usePermissions';
import { memberDisplayName } from '@/lib/member-display-name';
import { ServiceServerAvatar } from './ServiceServerAvatar';
import { ServiceStatusBadge } from './ServiceStatusBadge';
import { ServiceTableOrder, type ServiceTableOrderLabels } from './ServiceTableOrder';
import { formatTimeHHMM } from './service-status';
import type { ReassignFreeTable } from './ReassignTableDialog';
import type { ServiceServerVM, ServiceTableVM } from './service.types';
import type { Order } from '@/types/admin.types';

export interface ServiceTableDetailLabels extends ServiceTableOrderLabels {
  tableLabel: string;
  detailDescription: string;
  seatsLabel: string;
  statusFree: string;
  statusOccupied: string;
  memberFallback: string;
  arrivalRow: string;
  assignedServerSection: string;
  noServerAssigned: string;
  selectServer: string;
  releaseBtn: string;
  currentOrderSection: string;
  postesName: (postes: readonly string[] | undefined) => string;
}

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
  labels: ServiceTableDetailLabels;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-app-text-muted">{title}</h3>
      {children}
    </section>
  );
}

/** Detail de la table touchee, dans une Sheet: proprietes, serveur assigne, commande en cours. */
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
  const canAssign = useCanManageFloor();
  const assignedServer = vm?.assignment
    ? servers.find((s) => s.server.id === vm.assignment?.server_id)
    : undefined;
  const statusLabels = {
    free: labels.statusFree,
    occupied: labels.statusOccupied,
    reserved: labels.statusOccupied,
    cleaning: labels.statusOccupied,
  };

  return (
    <Sheet open={vm !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto bg-app-card p-0 sm:max-w-md">
        {vm && (
          <>
            <SheetHeader className="space-y-3 p-4 pr-12">
              <SheetTitle className="text-xl">
                {labels.tableLabel} {vm.table.display_name || vm.table.table_number}
              </SheetTitle>
              <SheetDescription className="sr-only">{labels.detailDescription}</SheetDescription>
              {/* Proprietes de la table en pastilles: statut, places, zone, serveur, ouverte depuis. */}
              <div className="flex flex-wrap gap-1.5">
                <ServiceStatusBadge status={vm.status} labels={statusLabels} />
                <Badge variant="outline" className="gap-1.5 font-normal">
                  <HugeiconsIcon icon={UserGroupIcon} size={14} strokeWidth={1.5} />
                  {vm.table.capacity} {labels.seatsLabel}
                </Badge>
                {vm.zone?.name && (
                  <Badge variant="outline" className="gap-1.5 font-normal">
                    <HugeiconsIcon icon={Location01Icon} size={14} strokeWidth={1.5} />
                    {vm.zone.name}
                  </Badge>
                )}
                {assignedServer && (
                  <Badge variant="outline" className="min-w-0 max-w-full gap-1.5 font-normal">
                    <HugeiconsIcon icon={UserIcon} size={14} strokeWidth={1.5} />
                    <span className="truncate">
                      {memberDisplayName(assignedServer.server, labels.memberFallback)}
                    </span>
                  </Badge>
                )}
                {vm.assignment && (
                  <Badge variant="outline" className="gap-1.5 font-normal">
                    <HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.5} />
                    {labels.arrivalRow} {formatTimeHHMM(vm.assignment.started_at)}
                  </Badge>
                )}
              </div>
            </SheetHeader>
            <Separator />
            <div className="space-y-5 p-4">
              <Section title={labels.assignedServerSection}>
                {assignedServer ? (
                  <Card className="flex items-center gap-2.5 p-2.5 shadow-none">
                    <ServiceServerAvatar
                      name={assignedServer.server.full_name}
                      className="size-8"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-app-text">
                        {memberDisplayName(assignedServer.server, labels.memberFallback)}
                      </p>
                      <p className="truncate text-xs text-app-text-muted">
                        {labels.postesName(assignedServer.server.postes)}
                      </p>
                    </div>
                    {vm.assignment && canAssign && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-11 text-status-error hover:bg-status-error/10 hover:text-status-error"
                        onClick={() => vm.assignment && onRelease(vm.assignment.id)}
                      >
                        {labels.releaseBtn}
                      </Button>
                    )}
                  </Card>
                ) : (
                  <>
                    <AdminEmptyState icon={UserIcon} title={labels.noServerAssigned} compact />
                    {canAssign && (
                      <Select onValueChange={(val) => onAssignServer(vm.table.id, val)}>
                        <SelectTrigger aria-label={labels.selectServer} className="h-11">
                          <SelectValue placeholder={labels.selectServer} />
                        </SelectTrigger>
                        <SelectContent>
                          {servers
                            .filter((s) => s.status !== 'break')
                            .map((s) => (
                              <SelectItem key={s.server.id} value={s.server.id}>
                                {memberDisplayName(s.server, labels.memberFallback)}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    )}
                  </>
                )}
              </Section>

              <Section title={labels.currentOrderSection}>
                <ServiceTableOrder
                  vm={vm}
                  currentOrder={currentOrder}
                  currency={currency}
                  freeTables={freeTables}
                  onReassigned={onReassigned}
                  labels={labels}
                />
              </Section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
