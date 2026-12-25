'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, RefreshIcon } from '@hugeicons/core-free-icons';
import { logger } from '@/lib/logger';
import { useOfflineError } from '@/hooks/useOfflineError';
import { Button } from '@/components/ui/button';
import { ErrorLayout } from '@/components/shared/ErrorLayout';
import { IconTile } from '@/components/admin/dashboard/IconTile';

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams();
  const site = params?.site as string | undefined;
  const t = useTranslations('common');

  const offline = useOfflineError(error);

  useEffect(() => {
    if (offline) return;
    Sentry.captureException(error);
    logger.error('Admin dashboard error', error);
  }, [error, offline]);

  return (
    <ErrorLayout
      variant="admin"
      media={<IconTile icon={Alert02Icon} />}
      title={offline ? t('errorPages.offlineTitle') : t('errorPages.adminErrorTitle')}
      description={offline ? t('errorPages.offlineBody') : t('errorPages.adminErrorBody')}
      actions={
        <>
          <Button asChild variant="outline">
            <Link href={site ? `/sites/${site}/admin` : '/'}>{t('backToDashboard')}</Link>
          </Button>
          <Button onClick={reset}>
            <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
            {t('retry')}
          </Button>
        </>
      }
      footer={
        process.env.NODE_ENV === 'development' ? (
          <p className="max-w-full break-all font-mono text-xs text-status-error">
            {error.message}
          </p>
        ) : null
      }
    />
  );
}
