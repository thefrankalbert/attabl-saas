import { HugeiconsIcon } from '@hugeicons/react';
import { GlassWaterIcon, Restaurant01Icon } from '@hugeicons/core-free-icons';

export interface PhotoPlaceholderProps {
  kind?: 'food' | 'drink';
  className?: string;
}

export function PhotoPlaceholder({ kind = 'food', className = '' }: PhotoPlaceholderProps) {
  const icon = kind === 'drink' ? GlassWaterIcon : Restaurant01Icon;
  return (
    <div
      className={`relative flex h-full w-full items-center justify-center bg-[var(--color-ivory)] ${className}`}
      aria-hidden
    >
      <HugeiconsIcon
        icon={icon}
        size={24}
        strokeWidth={1.4}
        className="h-1/3 w-1/3 text-[var(--color-ivory-fg)]"
      />
    </div>
  );
}
