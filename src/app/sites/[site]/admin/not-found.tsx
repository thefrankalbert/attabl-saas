'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { DashboardSquare01Icon, FileNotFoundIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { ErrorLayout } from '@/components/shared/ErrorLayout';
import { IconTile } from '@/components/admin/dashboard/IconTile';

export default function AdminNotFound() {
  const params = useParams();
  const site = params?.site as string | undefined;
  const t = useTranslations('common');

  return (
    <ErrorLayout
      variant="admin"
      media={<IconTile icon={FileNotFoundIcon} />}
      title={t('errorPages.adminNotFoundTitle')}
      description={t('errorPages.adminNotFoundBody')}
      actions={
        <Button asChild>
          <Link href={site ? `/sites/${site}/admin` : '/'}>
            <HugeiconsIcon icon={DashboardSquare01Icon} size={16} strokeWidth={1.5} />
            {t('backToDashboard')}
          </Link>
        </Button>
      }
    />
  );
}
