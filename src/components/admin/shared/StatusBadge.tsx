import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import { cn } from '@/lib/utils';

export type BadgeTone = 'success' | 'warning' | 'destructive' | 'info' | 'neutral';

const TONE_ICON: Record<BadgeTone, string> = {
  success: 'text-[var(--success)]',
  warning: 'text-[var(--warning)]',
  destructive: 'text-[var(--destructive)]',
  info: 'text-[var(--c-emporter)]',
  neutral: 'text-[var(--muted-foreground)]',
};

interface StatusBadgeProps {
  /** Colors only the leading icon; label stays muted (dashboard "soft" badge) */
  tone?: BadgeTone;
  icon?: IconSvgElement;
  children: React.ReactNode;
  className?: string;
}

/**
 * Canonical "soft" badge used across the admin, matching the dashboard
 * (OrdersTable) pattern: bordered, tokenized, light/dark-safe. Replaces the
 * legacy "full" pills (rounded-full + raw Tailwind color fills).
 */
export function StatusBadge({ tone = 'neutral', icon, children, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[0.625rem] border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)] whitespace-nowrap',
        className,
      )}
    >
      {icon && (
        <HugeiconsIcon
          icon={icon}
          size={13}
          strokeWidth={1.5}
          className={cn('shrink-0', TONE_ICON[tone])}
        />
      )}
      {children}
    </span>
  );
}
