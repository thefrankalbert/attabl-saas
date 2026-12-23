'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface OrderLoadErrorProps {
  onRetry: () => void;
  className?: string;
}

/** Order(s) could not be read: say so and offer a retry, never "nothing found". */
export function OrderLoadError({ onRetry, className }: OrderLoadErrorProps) {
  const t = useTranslations('tenant');

  return (
    <div
      className={cn(
        'h-full bg-white flex flex-col items-center justify-center px-4 text-center',
        className,
      )}
      style={{ color: 'var(--color-ink)' }}
    >
      <h1 className="mb-4" style={{ color: 'var(--color-ink-muted)' }}>
        {t('errorHint')}
      </h1>
      <Button
        onClick={onRetry}
        className="rounded-xl bg-[var(--color-ink)] px-6 py-3 font-medium text-white hover:bg-black"
      >
        {t('retry')}
      </Button>
    </div>
  );
}
