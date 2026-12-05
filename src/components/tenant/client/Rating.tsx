import { HugeiconsIcon } from '@hugeicons/react';
import { StarIcon } from '@hugeicons/core-free-icons';

export interface RatingProps {
  value: number;
  count?: number | null;
  size?: number;
}

export function Rating({ value, count, size = 13 }: RatingProps) {
  return (
    <span
      className="inline-flex items-center gap-1 font-semibold tabular-nums tracking-[-0.1px] text-[var(--color-ink-2)]"
      style={{ fontSize: size }}
    >
      <HugeiconsIcon
        icon={StarIcon}
        size={24}
        strokeWidth={0}
        className="text-[var(--color-rating)]"
        style={{ width: size + 1, height: size + 1 }}
        fill="currentColor"
      />
      {value.toFixed(1)}
      {count != null && (
        <span className="font-normal text-[var(--color-ink-muted)]">({count})</span>
      )}
    </span>
  );
}
