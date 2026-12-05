'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface EnterpriseStripProps {
  supportHref: string;
}

/**
 * Slim "contact sales" row under the self-service plans, for tenants whose
 * needs outgrow Business (multi-site, high volume, custom).
 */
export function EnterpriseStrip({ supportHref }: EnterpriseStripProps) {
  const t = useTranslations('admin');

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-app-text">{t('subscription.enterpriseTitle')}</p>
          <p className="mt-0.5 text-sm text-app-text-secondary">
            {t('subscription.enterpriseDesc')}
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link href={supportHref}>{t('subscription.enterpriseCta')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
