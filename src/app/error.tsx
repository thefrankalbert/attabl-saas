'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { RefreshIcon } from '@hugeicons/core-free-icons';
import { logger } from '@/lib/logger';
import { useOfflineError } from '@/hooks/useOfflineError';
import { Button } from '@/components/ui/button';
import {
  ErrorLayout,
  PUBLIC_CTA_PRIMARY,
  PUBLIC_CTA_SECONDARY,
} from '@/components/shared/ErrorLayout';
import { attemptChunkReload } from '@/lib/utils/chunk-reload';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');

  const offline = useOfflineError(error);

  useEffect(() => {
    if (offline) return;
    // Stale chunk after a deploy: reload once to fetch the fresh bundle instead
    // of leaving the user stuck on this error page.
    if (attemptChunkReload(error)) return;
    Sentry.captureException(error);
    logger.error('Application error', error);
  }, [error, offline]);

  return (
    <ErrorLayout
      variant="public"
      eyebrow={offline ? t('errorPages.offlineEyebrow') : t('errorPages.eyebrow500')}
      title={offline ? t('errorPages.offlineTitle') : t('errorPages.publicErrorTitle')}
      description={offline ? t('errorPages.offlineBody') : t('errorPages.publicErrorBody')}
      actions={
        <>
          <Button onClick={reset} className={PUBLIC_CTA_PRIMARY}>
            <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
            {t('retry')}
          </Button>
          <Button asChild className={PUBLIC_CTA_SECONDARY}>
            <Link href="/">{t('backToHome')}</Link>
          </Button>
        </>
      }
      footer={
        process.env.NODE_ENV === 'development' ? (
          <p className="max-w-full break-all font-mono text-xs text-encre/60 dark:text-white/60">
            {error.message}
            {error.digest ? ` (digest ${error.digest})` : null}
          </p>
        ) : null
      }
    />
  );
}
