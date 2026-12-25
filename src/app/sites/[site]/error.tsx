'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { useTranslations } from 'next-intl';
import { Alert02Icon } from '@hugeicons/core-free-icons';
import { logger } from '@/lib/logger';
import { useOfflineError } from '@/hooks/useOfflineError';
import { Button } from '@/components/ui/button';
import {
  ErrorLayout,
  STOREFRONT_CTA_PRIMARY,
  STOREFRONT_CTA_SECONDARY,
} from '@/components/shared/ErrorLayout';
import { useStorefrontHref } from '@/lib/storefront-href';

export default function TenantError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams();
  const site = params?.site as string | undefined;
  const href = useStorefrontHref(site ?? '');
  const t = useTranslations('tenant');
  const tCommon = useTranslations('common');

  const offline = useOfflineError(error);

  useEffect(() => {
    if (offline) return;
    Sentry.captureException(error);
    logger.error('Tenant page error', error);
  }, [error, offline]);

  return (
    <ErrorLayout
      variant="storefront"
      icon={Alert02Icon}
      title={offline ? tCommon('errorPages.offlineTitle') : t('errorPages.errorTitle')}
      description={offline ? tCommon('errorPages.offlineBody') : t('errorPages.errorBody')}
      actions={
        <>
          <Button onClick={reset} className={STOREFRONT_CTA_PRIMARY}>
            {t('retry')}
          </Button>
          <Button asChild className={STOREFRONT_CTA_SECONDARY}>
            <Link href={site ? href('/menu') : '/'}>{t('backToMenu')}</Link>
          </Button>
        </>
      }
      footer={
        process.env.NODE_ENV === 'development' ? (
          <p className="max-w-full break-all font-mono text-xs text-[var(--color-status-error)]">
            {error.message}
          </p>
        ) : null
      }
    />
  );
}
