'use client';

import { useSubscription } from '@/contexts/SubscriptionContext';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { ArrowRight01Icon, Cancel01Icon, Clock01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface TrialBannerProps {
  tenantSlug: string;
  /** Faux pour qui ne peut pas ouvrir /subscription (le personnel). */
  showPlansLink?: boolean;
}

export function TrialBanner({ tenantSlug, showPlansLink = true }: TrialBannerProps) {
  const { isInTrial, daysRemaining } = useSubscription();
  const t = useTranslations('trial');
  const [isDismissed, setIsDismissed] = useState(false);

  // Visible pendant TOUT l'essai (decision du 2026-12-03): le restaurateur
  // doit savoir des le premier jour qu'il paiera par carte a la fin. Le
  // personnel, qui ne peut pas payer, ne le voit qu'a l'approche de la fin.
  if (!isInTrial || isDismissed || (daysRemaining > 3 && !showPlansLink)) {
    return null;
  }

  const upgradeUrl = `/sites/${tenantSlug}/admin/subscription`;
  const styleConfig = getStyleConfig(daysRemaining);

  const message =
    daysRemaining <= 1 ? t('expiresToday') : t('daysRemaining', { count: daysRemaining });

  return (
    <div
      className={`flex items-center justify-between gap-2 border-b px-4 py-2.5 text-xs sm:gap-3 sm:text-sm ${styleConfig.containerClass}`}
      role="status"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <HugeiconsIcon
          icon={Clock01Icon}
          size={16}
          strokeWidth={1.5}
          className={`flex-shrink-0 ${styleConfig.iconClass}`}
        />
        <span className={`font-medium ${styleConfig.textClass}`}>
          {message} {t('cardNotice')}
        </span>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1">
        {showPlansLink && (
          <Link
            href={upgradeUrl}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition-opacity hover:opacity-90 ${styleConfig.ctaClass}`}
          >
            {t('choosePlan')}
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.5} />
          </Link>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setIsDismissed(true)}
          className={`h-auto w-auto flex-shrink-0 rounded-full p-1 transition-colors ${styleConfig.closeClass}`}
          aria-label={t('closeAriaLabel')}
        >
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.5} />
        </Button>
      </div>
    </div>
  );
}

interface StyleConfig {
  containerClass: string;
  iconClass: string;
  textClass: string;
  ctaClass: string;
  closeClass: string;
}

function getStyleConfig(daysRemaining: number): StyleConfig {
  if (daysRemaining <= 1) {
    return {
      containerClass: 'bg-status-error/10 border-status-error/20',
      iconClass: 'text-status-error',
      textClass: 'text-status-error',
      ctaClass: 'bg-status-error-solid text-white',
      closeClass: 'text-status-error hover:bg-status-error/10',
    };
  }

  if (daysRemaining === 2) {
    return {
      containerClass: 'bg-status-warning/10 border-status-warning/20',
      iconClass: 'text-status-warning',
      textClass: 'text-status-warning',
      ctaClass: 'bg-status-warning-solid text-white',
      closeClass: 'text-status-warning hover:bg-status-warning/10',
    };
  }

  return {
    containerClass: 'bg-status-info/10 border-status-info/20',
    iconClass: 'text-status-info',
    textClass: 'text-status-info',
    ctaClass: 'bg-status-info-solid text-white',
    closeClass: 'text-status-info hover:bg-status-info/10',
  };
}
