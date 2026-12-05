'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Check, Layout } from 'lucide-react';
import type { OnboardingData } from '@/app/onboarding/page';
import {
  ESTABLISHMENT_TYPE_LABEL_KEY,
  type OnboardingEstablishmentType,
} from '@/lib/establishment-types';

interface LaunchSummaryCardProps {
  data: OnboardingData;
  accentColor: string;
  /** `blocked`: le lancement sera refuse tant que ce point n'est pas corrige. */
  completedItems: Array<{ label: string; done: boolean; blocked?: boolean }>;
}

export function LaunchSummaryCard({ data, accentColor, completedItems }: LaunchSummaryCardProps) {
  const t = useTranslations('onboarding');

  return (
    <div className="mb-6 rounded-xl border border-app-border bg-app-elevated p-5 shadow-sm">
      <div className="mb-5 flex items-center gap-4">
        <div
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-app-border shadow-sm"
          style={{ backgroundColor: accentColor }}
        >
          {data.logoUrl ? (
            <Image
              src={data.logoUrl}
              alt="Logo"
              width={56}
              height={56}
              // Apercu local (blob:, data:) ou hote de developpement http: pas d'optimiseur.
              unoptimized={!data.logoUrl.startsWith('https://')}
              className="h-full w-full rounded-xl object-cover"
            />
          ) : (
            <Layout className="h-7 w-7 text-white" />
          )}
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold tracking-tight text-app-text">
            {data.tenantName}
          </h2>
          <p className="truncate text-sm text-app-text-secondary">
            {t(
              ESTABLISHMENT_TYPE_LABEL_KEY[data.establishmentType as OnboardingEstablishmentType] ??
                'typeOther',
            )}{' '}
            &bull; {data.city || t('cityNotSet')}
          </p>
        </div>
      </div>

      {/* Checklist */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {completedItems.map((item, i) => (
          <div key={i} className="flex items-center gap-3 py-1">
            <div
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                item.done ? 'bg-accent text-accent-text' : 'bg-app-elevated text-app-text-muted'
              }`}
            >
              <Check className="h-3 w-3" />
            </div>
            {/* Contre-audit 4: un point non fait porte une information, il garde un
                contraste AA (text-app-text-secondary, plus text-app-text-muted). */}
            <span
              className={`text-sm ${
                item.done
                  ? 'text-app-text'
                  : item.blocked
                    ? 'text-status-error'
                    : 'text-app-text-secondary'
              }`}
            >
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
