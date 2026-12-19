'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { BillingInterval } from '@/types/billing';
import { BILLING_INTERVALS, intervalSavingsPct } from './pricing-format';

interface BillingIntervalToggleProps {
  value: BillingInterval;
  onChange: (interval: BillingInterval) => void;
}

/**
 * Segmented control for the billing interval. The yearly option
 * surfaces its savings as a semantic success badge instead of baking "-15%"
 * into the label text.
 */
export function BillingIntervalToggle({ value, onChange }: BillingIntervalToggleProps) {
  const t = useTranslations('admin');

  const label: Record<BillingInterval, string> = {
    monthly: t('subscription.monthly'),
    yearly: t('subscription.yearly'),
  };

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      // Radix renvoie '' au reclic sur le choix actif: l'echeance reste toujours choisie.
      onValueChange={(next) => next && onChange(next as BillingInterval)}
      aria-label={t('subscription.billingIntervalLabel')}
    >
      {BILLING_INTERVALS.map((interval) => {
        const savings = intervalSavingsPct(interval);
        return (
          <ToggleGroupItem
            key={interval}
            value={interval}
            className="flex-none gap-1.5 px-3 text-xs data-[state=on]:bg-app-elevated data-[state=on]:text-app-text"
          >
            {label[interval]}
            {savings > 0 && (
              <Badge variant="success">{t('subscription.savingsBadge', { pct: savings })}</Badge>
            )}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
