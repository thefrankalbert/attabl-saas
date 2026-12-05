'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { MenuRestaurantIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { ErrorLayout, STOREFRONT_CTA_PRIMARY } from '@/components/shared/ErrorLayout';

export default function TenantNotFound() {
  const params = useParams();
  const site = params?.site as string | undefined;
  const t = useTranslations('tenant');

  return (
    <ErrorLayout
      variant="storefront"
      icon={MenuRestaurantIcon}
      title={t('errorPages.notFoundTitle')}
      description={t('errorPages.notFoundBody')}
      actions={
        <Button asChild className={STOREFRONT_CTA_PRIMARY}>
          <Link href={site ? `/sites/${site}/menu` : '/'}>{t('backToMenu')}</Link>
        </Button>
      }
    />
  );
}
