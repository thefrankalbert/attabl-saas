'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useStorefrontHref } from '@/lib/storefront-href';

interface OrdersTabsProps {
  tenantSlug: string;
  showHistory: boolean;
  activeLabel: string;
  historyLabel: string;
}

export default function OrdersTabs({
  tenantSlug,
  showHistory,
  activeLabel,
  historyLabel,
}: OrdersTabsProps) {
  const href = useStorefrontHref(tenantSlug);
  return (
    <div className="inline-flex w-fit items-center gap-1 rounded-[var(--radius-pill)] border border-[var(--color-divider)] bg-[var(--color-surface-alt)] p-[3px]">
      <Link
        href={href('/orders')}
        className={cn(
          // Onglet de 31 px: zone sensible etendue a 45 px en hauteur (regle 44 px)
          // sans changer le dessin (audit convive C19).
          "relative rounded-[var(--radius-pill)] px-4 py-1.5 text-[12.5px] font-medium tracking-[-0.2px] transition-colors before:absolute before:inset-x-0 before:-inset-y-[7px] before:content-['']",
          !showHistory ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]',
        )}
      >
        {activeLabel}
      </Link>
      <Link
        href={href('/orders?history=true')}
        className={cn(
          // Onglet de 31 px: zone sensible etendue a 45 px en hauteur (regle 44 px)
          // sans changer le dessin (audit convive C19).
          "relative rounded-[var(--radius-pill)] px-4 py-1.5 text-[12.5px] font-medium tracking-[-0.2px] transition-colors before:absolute before:inset-x-0 before:-inset-y-[7px] before:content-['']",
          showHistory ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]',
        )}
      >
        {historyLabel}
      </Link>
    </div>
  );
}
