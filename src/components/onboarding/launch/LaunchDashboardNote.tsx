'use client';

import { useTranslations } from 'next-intl';
import { DashboardSquare01Icon } from '@hugeicons/core-free-icons';

import { IconTile } from '@/components/admin/dashboard/IconTile';
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item';

export function LaunchDashboardNote() {
  const t = useTranslations('onboarding');

  return (
    <Item variant="muted" className="mb-6">
      <ItemMedia>
        <IconTile icon={DashboardSquare01Icon} size="sm" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{t('dashboardNextTitle')}</ItemTitle>
        <ItemDescription className="line-clamp-none">{t('dashboardNextDesc')}</ItemDescription>
      </ItemContent>
    </Item>
  );
}
