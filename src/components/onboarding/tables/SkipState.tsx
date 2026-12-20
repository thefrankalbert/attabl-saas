'use client';

import { Time04Icon } from '@hugeicons/core-free-icons';
import { useTranslations } from 'next-intl';

import { Item, ItemContent, ItemDescription, ItemMedia } from '@/components/ui/item';

import { IconTile } from '@/components/admin/dashboard/IconTile';

export function SkipState({ count }: { count: number }) {
  const t = useTranslations('onboarding');

  return (
    <Item variant="outline">
      <ItemMedia>
        <IconTile icon={Time04Icon} size="sm" />
      </ItemMedia>
      <ItemContent>
        <ItemDescription className="line-clamp-none">{t('skipInfo', { count })}</ItemDescription>
      </ItemContent>
    </Item>
  );
}
