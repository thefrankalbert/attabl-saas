import type { ServiceTableStatus } from './service.types';

export interface ServiceStatusLabels {
  free: string;
  occupied: string;
  reserved: string;
  cleaning: string;
}

/** Variante de Badge shadcn (tokens status-*) de chaque statut de table. */
export const STATUS_BADGE = {
  free: 'success',
  occupied: 'info',
  reserved: 'warning',
  cleaning: 'secondary',
} as const satisfies Record<ServiceTableStatus, 'success' | 'info' | 'warning' | 'secondary'>;

/** Couleur d'une table du plan (bouton): bord, fond et texte par statut, survol compris. */
export const STATUS_PLAN_CLS: Record<ServiceTableStatus, string> = {
  free: 'border-status-success bg-status-success-bg text-status-success hover:border-status-success hover:bg-status-success-bg hover:text-status-success',
  occupied:
    'border-status-info bg-status-info-bg text-status-info hover:border-status-info hover:bg-status-info-bg hover:text-status-info',
  reserved:
    'border-status-warning bg-status-warning-bg text-status-warning hover:border-status-warning hover:bg-status-warning-bg hover:text-status-warning',
  cleaning:
    'border-app-border bg-app-elevated text-app-text-muted hover:bg-app-elevated hover:text-app-text-muted',
};

/** Pastille de couleur d'une puce de filtre. */
export const STATUS_DOT: Record<ServiceTableStatus, string> = {
  free: 'bg-status-success',
  occupied: 'bg-status-info',
  reserved: 'bg-status-warning',
  cleaning: 'bg-status-error',
};

export function statusLabel(status: ServiceTableStatus, labels: ServiceStatusLabels): string {
  return labels[status];
}
