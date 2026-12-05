import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';

/** Tuile carree d'icone (reference des tableaux de bord valides): degrade discret, bord, ombre fine. */
export function IconTile({
  icon,
  size = 'md',
  className,
}: {
  icon: IconSvgElement;
  size?: 'md' | 'sm';
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg border border-app-border bg-gradient-to-b from-app-card to-app-elevated text-app-text-secondary shadow-xs',
        size === 'md' ? 'size-10' : 'size-9',
        className,
      )}
    >
      <HugeiconsIcon icon={icon} size={size === 'md' ? 20 : 18} strokeWidth={1.5} />
    </div>
  );
}
