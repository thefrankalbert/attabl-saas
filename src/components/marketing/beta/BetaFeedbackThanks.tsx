'use client';

import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function BetaFeedbackThanks({ onAnother }: { onAnother: () => void }) {
  const t = useTranslations('betaFeedback');
  return (
    <div className="py-10 text-center" role="status">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
        <Check className="h-7 w-7 text-zinc-950 dark:text-zinc-50" strokeWidth={2} />
      </div>
      <h2 className="mt-5 text-2xl font-semibold tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
        {t('thanksTitle')}
      </h2>
      <p className="mx-auto mt-2 max-w-[340px] text-[15px] leading-[1.5] text-zinc-600 dark:text-zinc-400">
        {t('thanksText')}
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={onAnother}
        className="mt-6 min-h-[44px] rounded-[10px] border-zinc-200 px-6 text-[15px] font-semibold dark:border-zinc-800"
      >
        {t('another')}
      </Button>
    </div>
  );
}
