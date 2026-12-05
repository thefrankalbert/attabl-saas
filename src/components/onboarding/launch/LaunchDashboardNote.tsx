'use client';

import { useTranslations } from 'next-intl';
import { DashboardSquare01Icon } from '@hugeicons/core-free-icons';

import { IconTile } from '@/components/admin/dashboard/IconTile';

export function LaunchDashboardNote() {
  const t = useTranslations('onboarding');

  return (
    <div className="mb-6 flex items-start gap-3 rounded-lg border border-app-border bg-app-elevated/40 p-4">
      <IconTile icon={DashboardSquare01Icon} size="sm" />
      <div>
        <p className="mb-0.5 text-sm font-semibold text-app-text">{t('dashboardNextTitle')}</p>
        <p className="text-xs leading-relaxed text-app-text-secondary">{t('dashboardNextDesc')}</p>
      </div>
    </div>
  );
}
