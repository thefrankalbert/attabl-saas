'use client';

import { useTranslations } from 'next-intl';
import { CheckmarkCircle02Icon, Store01Icon } from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';

import { IconTile } from '@/components/admin/dashboard/IconTile';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { cn } from '@/lib/utils';
import type { OnboardingData } from '@/app/onboarding/page';
import { establishmentTypeLabelKey } from '@/lib/establishment-types';

import { Ico } from '../onboarding-ui';

interface LaunchSummaryCardProps {
  data: OnboardingData;
  accentColor: string;
  /** `blocked`: le lancement sera refuse tant que ce point n'est pas corrige. */
  completedItems: Array<{ label: string; done: boolean; blocked?: boolean; icon: IconSvgElement }>;
}

export function LaunchSummaryCard({ data, accentColor, completedItems }: LaunchSummaryCardProps) {
  const t = useTranslations('onboarding');

  return (
    <Card className="mb-3 overflow-hidden">
      <CardHeader className="flex-row items-center gap-3 space-y-0 border-b border-border p-3">
        <Avatar className="size-11 rounded-lg border" style={{ backgroundColor: accentColor }}>
          <AvatarImage src={data.logoUrl || undefined} alt={t('logoLabel')} />
          <AvatarFallback className="rounded-lg bg-transparent">
            <Ico icon={Store01Icon} size={22} className="text-white" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <CardTitle className="truncate text-lg">{data.tenantName}</CardTitle>
          <CardDescription className="break-words">
            {t(establishmentTypeLabelKey(data.establishmentType) ?? 'typeOther')} &bull;{' '}
            {data.city || t('cityNotSet')}
          </CardDescription>
        </div>
      </CardHeader>

      <ItemGroup className="grid sm:grid-cols-2">
        {completedItems.map((item) => (
          <Item key={item.label} size="sm" className="flex-nowrap gap-2 px-3 py-1.5">
            <ItemMedia>
              <IconTile icon={item.icon} size="sm" />
            </ItemMedia>
            <ItemContent>
              {/* Contre-audit 4: un point non fait garde un contraste AA. */}
              <ItemTitle
                className={cn(
                  'font-normal',
                  !item.done && (item.blocked ? 'text-status-error' : 'text-app-text-secondary'),
                )}
              >
                {item.label}
              </ItemTitle>
            </ItemContent>
            <ItemActions>
              {item.done ? (
                <Ico
                  icon={CheckmarkCircle02Icon}
                  size={18}
                  className="shrink-0 text-status-success"
                />
              ) : item.blocked ? (
                <Badge variant="destructive">{t('toFix')}</Badge>
              ) : (
                <Badge variant="secondary">{t('toComplete')}</Badge>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </Card>
  );
}
