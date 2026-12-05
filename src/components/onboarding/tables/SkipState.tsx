'use client';

import { Time04Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { IconTile } from '@/components/admin/dashboard/IconTile';

export function SkipState() {
  const t = useTranslations('onboarding');

  return (
    <div className="flex items-center gap-3 rounded-lg border border-app-border bg-app-elevated/40 p-4">
      <IconTile icon={Time04Icon} size="sm" />
      <p className="text-sm text-app-text-secondary">{t('skipInfo')}</p>
    </div>
  );
}
