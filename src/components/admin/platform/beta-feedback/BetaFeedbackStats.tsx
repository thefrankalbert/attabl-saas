'use client';

import {
  Alert02Icon,
  Notification01Icon,
  StarIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { IconTile } from '@/components/admin/dashboard/IconTile';
import type { BetaStats } from './beta-feedback-data';

function Stat({ icon, label, value }: { icon: IconSvgElement; label: string; value: string }) {
  return (
    <Card className="flex min-w-0 items-center gap-3 p-4">
      <IconTile icon={icon} size="sm" />
      <div className="min-w-0">
        <p className="break-words text-xs text-app-text-muted">{label}</p>
        <p className="text-xl font-semibold leading-tight tabular-nums">{value}</p>
      </div>
    </Card>
  );
}

/** Quatre petites cartes en tete de console : note moyenne, retours, blocages, nouveaux. */
export function BetaFeedbackStats({ stats }: { stats: BetaStats }) {
  const t = useTranslations('admin.platform.betaFeedback');
  const locale = useLocale();
  const average =
    stats.averageNote === null
      ? t('stats.noAverage')
      : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(stats.averageNote)} / 5`;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat icon={StarIcon} label={t('stats.average')} value={average} />
      <Stat
        icon={UserGroupIcon}
        label={t('stats.experiences')}
        value={String(stats.experienceCount)}
      />
      <Stat icon={Alert02Icon} label={t('stats.blocked')} value={String(stats.blockedCount)} />
      <Stat icon={Notification01Icon} label={t('stats.new')} value={String(stats.newCount)} />
    </div>
  );
}
