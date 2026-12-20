'use client';

import { HugeiconsIcon } from '@hugeicons/react';
import { Clock01Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

interface ClosedNowNoticeProps {
  /** Opening state computed server-side from the restaurant's hours and time zone. */
  isOpen: boolean;
}

/**
 * Owner decision (2026-12-20, audit finding D1): outside opening hours the
 * customer is WARNED, never blocked. A restaurant that forgets to update its
 * hours must not lose orders. Same solid amber palette as TableOccupiedNotice
 * (the storefront stays light in dark mode).
 */
export function ClosedNowNotice({ isOpen }: ClosedNowNoticeProps) {
  const t = useTranslations('tenant');
  if (isOpen) return null;

  return (
    <div
      role="status"
      className="mx-3 mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-900"
    >
      <HugeiconsIcon
        icon={Clock01Icon}
        size={16}
        strokeWidth={1.5}
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
        aria-hidden
      />
      <p className="flex-1 text-xs leading-snug">{t('closedNowNotice')}</p>
    </div>
  );
}
