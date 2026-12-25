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

// Erreur juste apres une commande: le client croit souvent qu'elle n'est pas
// partie et recommande (doublon en cuisine). On l'envoie d'abord vers ses
// commandes, "Reessayer" passe au second plan. Le menu et la navigation du
// convive restent visibles autour (le boundary est sous le layout vitrine).
export default function OrderConfirmedError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams();
  const site = params?.site as string | undefined;
  const t = useTranslations('tenant');
  const tCommon = useTranslations('common');
  const href = useStorefrontHref(site ?? '');

  const offline = useOfflineError(error);

  useEffect(() => {
    if (offline) return;
    Sentry.captureException(error);
    logger.error('Order confirmation page error', error);
  }, [error, offline]);

  return (
    <ErrorLayout
      variant="storefront"
      icon={Alert02Icon}
      title={offline ? tCommon('errorPages.offlineTitle') : t('errorPages.orderErrorTitle')}
      description={
        offline
          ? `${t('errorPages.orderErrorBody')} ${tCommon('errorPages.offlineBody')}`
          : t('errorPages.orderErrorBody')
      }
      actions={
        <>
          <Button asChild className={STOREFRONT_CTA_PRIMARY}>
            <Link href={site ? href('/orders') : '/'}>{t('errorPages.myOrders')}</Link>
          </Button>
          <Button onClick={reset} className={STOREFRONT_CTA_SECONDARY}>
            {t('retry')}
          </Button>
        </>
      }
    />
  );
}
