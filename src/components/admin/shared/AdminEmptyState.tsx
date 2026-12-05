import type { IconSvgElement } from '@hugeicons/react';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';

/** Etat vide commun des pages admin: tuile d'icone, titre court, phrase d'aide, action facultative. */
export function AdminEmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon: IconSvgElement;
  title: string;
  description?: string;
  action?: React.ReactNode;
  /** Version serree pour une colonne ou un panneau etroit: bord en pointilles, titre en petit. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <Empty
      className={cn(
        'border border-app-border',
        compact && 'flex-none gap-0 border-dashed p-4 md:p-4 [&_[data-slot=empty-title]]:text-xs',
        className,
      )}
    >
      <EmptyHeader>
        <EmptyMedia>
          <IconTile icon={icon} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
