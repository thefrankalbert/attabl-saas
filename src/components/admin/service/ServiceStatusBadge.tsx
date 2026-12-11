import { Badge } from '@/components/ui/badge';
import { STATUS_BADGE, statusLabel, type ServiceStatusLabels } from './service-status-meta';
import type { ServiceTableStatus } from './service.types';

export function ServiceStatusBadge({
  status,
  labels,
}: {
  status: ServiceTableStatus;
  labels: ServiceStatusLabels;
}) {
  return <Badge variant={STATUS_BADGE[status]}>{statusLabel(status, labels)}</Badge>;
}
