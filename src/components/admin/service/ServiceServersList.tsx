'use client';

import { useMemo } from 'react';
import type { IconSvgElement } from '@hugeicons/react';
import { UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { useCanManageFloor } from '@/hooks/usePermissions';
import { ServiceServerCard, type ServiceServerCardLabels } from './ServiceServerCard';
import type { ServiceServerVM } from './service.types';

export interface ServiceServersListLabels extends ServiceServerCardLabels {
  inService: string;
  available: string;
  onBreak: string;
  availableStateEmpty: string;
  inServiceEmpty: string;
  dragHint: string;
}

interface Props {
  servers: ServiceServerVM[];
  highlightServerId: string | null;
  labels: ServiceServersListLabels;
  onHighlightServer: (serverId: string | null) => void;
}

function Group({
  title,
  servers,
  empty,
  highlightServerId,
  labels,
  onHighlightServer,
}: {
  title: string;
  servers: ServiceServerVM[];
  empty?: { icon: IconSvgElement; text: string };
  highlightServerId: string | null;
  labels: ServiceServerCardLabels;
  onHighlightServer: (serverId: string | null) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-app-text-muted">
        {title} ({servers.length})
      </p>
      {servers.length === 0 && empty ? (
        <AdminEmptyState compact icon={empty.icon} title={empty.text} />
      ) : (
        servers.map((vm) => (
          <ServiceServerCard
            key={vm.server.id}
            vm={vm}
            highlighted={highlightServerId === vm.server.id}
            labels={labels}
            onHighlight={onHighlightServer}
          />
        ))
      )}
    </div>
  );
}

/** Serveurs en service, disponibles, puis en pause; le conseil de glisser n'est donne qu'a qui peut assigner. */
export function ServiceServersList({
  servers,
  highlightServerId,
  labels,
  onHighlightServer,
}: Props) {
  const canAssign = useCanManageFloor();
  const groups = useMemo(
    () => ({
      inService: servers.filter((vm) => vm.status === 'busy'),
      available: servers.filter((vm) => vm.status === 'online'),
      onBreak: servers.filter((vm) => vm.status === 'break'),
    }),
    [servers],
  );
  const common = { highlightServerId, labels, onHighlightServer };

  return (
    <div className="space-y-4">
      <Group
        title={labels.inService}
        servers={groups.inService}
        empty={{ icon: UserGroupIcon, text: labels.inServiceEmpty }}
        {...common}
      />
      <Group
        title={labels.available}
        servers={groups.available}
        empty={{ icon: UserIcon, text: labels.availableStateEmpty }}
        {...common}
      />
      {groups.onBreak.length > 0 && (
        <Group title={labels.onBreak} servers={groups.onBreak} {...common} />
      )}
      {canAssign && <p className="text-center text-xs text-app-text-muted">{labels.dragHint}</p>}
    </div>
  );
}
