'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDownRight01Icon, ArrowUpRight01Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';

// --- Trend badge ----------------------------------------

export function TrendBadge({ value }: { value: number }) {
  if (value === 0) return null;
  const isUp = value > 0;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums',
        isUp ? 'text-[var(--success)]' : 'text-[var(--destructive)]',
      )}
    >
      {isUp ? (
        <HugeiconsIcon icon={ArrowUpRight01Icon} size={12} strokeWidth={1.5} />
      ) : (
        <HugeiconsIcon icon={ArrowDownRight01Icon} size={12} strokeWidth={1.5} />
      )}
      {Math.abs(value)}%
    </span>
  );
}
