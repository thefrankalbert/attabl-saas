'use client';

import { Alert02Icon } from '@hugeicons/core-free-icons';
import { AdminEmptyState } from '@/components/admin/shared/AdminEmptyState';
import { Button } from '@/components/ui/button';

/** Erreur de chargement d'un rapport: message et bouton Reessayer. */
export function ReportLoadError({
  title,
  retryLabel,
  onRetry,
}: {
  title: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="flex flex-1 min-h-0 flex-col justify-center py-10">
      <AdminEmptyState
        icon={Alert02Icon}
        title={title}
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        }
      />
    </div>
  );
}
