import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';

/**
 * Tuile carree d'icone du tableau de bord (degrade discret, bord, ombre fine),
 * en zinc : le site public gere le sombre par `dark:` et non par les tokens admin.
 */
export function BetaIconTile({
  icon,
  size = 20,
  className,
}: {
  icon: IconSvgElement;
  size?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-gradient-to-b from-white to-zinc-100 text-zinc-600 shadow-xs transition-colors dark:border-zinc-800 dark:from-zinc-900 dark:to-zinc-950 dark:text-zinc-300',
        className,
      )}
    >
      <HugeiconsIcon icon={icon} size={size} strokeWidth={1.5} />
    </div>
  );
}
