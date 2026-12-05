'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { CheckmarkCircle02Icon, Store01Icon } from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';

import { IconTile } from '@/components/admin/dashboard/IconTile';
import { Badge } from '@/components/ui/badge';
import type { OnboardingData } from '@/app/onboarding/page';

import { Ico } from '../onboarding-ui';
import { establishmentTypes } from '../establishment/IdentitySection';

interface LaunchSummaryCardProps {
  data: OnboardingData;
  accentColor: string;
  /** `blocked`: le lancement sera refuse tant que ce point n'est pas corrige. */
  completedItems: Array<{ label: string; done: boolean; blocked?: boolean; icon: IconSvgElement }>;
}

export function LaunchSummaryCard({ data, accentColor, completedItems }: LaunchSummaryCardProps) {
  const t = useTranslations('onboarding');
  const typeKey = establishmentTypes.find((e) => e.id === data.establishmentType)?.titleKey;

  return (
    <div className="mb-6 overflow-hidden rounded-lg border border-app-border">
      <div className="flex items-center gap-4 border-b border-app-border p-4">
        <div
          className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-app-border"
          style={{ backgroundColor: accentColor }}
        >
          {data.logoUrl ? (
            <Image
              src={data.logoUrl}
              alt={t('logoLabel')}
              width={56}
              height={56}
              // Apercu local (blob:, data:) ou hote de developpement http: pas d'optimiseur.
              unoptimized={!data.logoUrl.startsWith('https://')}
              className="h-full w-full rounded-xl object-cover"
            />
          ) : (
            <Ico icon={Store01Icon} size={28} className="text-white" />
          )}
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold tracking-tight text-app-text">
            {data.tenantName}
          </h2>
          <p className="truncate text-sm text-app-text-secondary">
            {typeKey ? t(typeKey) : data.establishmentType} &bull; {data.city || t('cityNotSet')}
          </p>
        </div>
      </div>

      {/* Checklist */}
      <ul>
        {completedItems.map((item, i) => (
          <li
            key={i}
            className="flex items-center gap-3 border-b border-app-border px-4 py-3 last:border-b-0"
          >
            <IconTile icon={item.icon} size="sm" />
            {/* Contre-audit 4: un point non fait porte une information, il garde un
                contraste AA (text-app-text-secondary, plus text-app-text-muted). */}
            <span
              className={`min-w-0 flex-1 text-sm ${
                item.done
                  ? 'text-app-text'
                  : item.blocked
                    ? 'text-status-error'
                    : 'text-app-text-secondary'
              }`}
            >
              {item.label}
            </span>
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
          </li>
        ))}
      </ul>
    </div>
  );
}
