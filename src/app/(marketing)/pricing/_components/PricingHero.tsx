'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { PageIntro } from '@/components/marketing/page/MarketingPage';
import { cn } from '@/lib/utils';
import type { BillingPeriod } from '../pricing-data';

// `px-2.5` en dessous de `sm`: garde le selecteur de periode et son "-15%" dans
// la colonne de 335px d'un telephone de 375 (debordement mesure le 2026-11-06,
// quand il avait trois onglets). L'aspect sur grand ecran ne bouge pas.
const PILL =
  'h-auto min-h-11 rounded-full px-2.5 py-2 text-[14px] font-medium shadow-none transition-colors hover:bg-transparent sm:px-[18px]';
const PILL_ON =
  'bg-encre text-white hover:bg-encre hover:text-white dark:bg-white dark:text-encre dark:hover:bg-white dark:hover:text-encre';
const PILL_OFF = 'bg-transparent text-encre/70 dark:text-white/70';

export function PricingHero({
  effectivePeriod,
  setPeriod,
}: {
  effectivePeriod: BillingPeriod;
  setPeriod: (period: BillingPeriod) => void;
}) {
  const t = useTranslations('marketing.pricing');

  return (
    <PageIntro
      eyebrow={t('hero.eyebrow')}
      title={t('hero.title')}
      lead={t('hero.subtitle')}
      aside={
        <div className="lg:justify-self-end">
          {/* Selecteur de periode: Mensuel et Annuel, les deux seules periodes
              d'abonnement d'ATTABL. `flex-wrap` + `max-w-full`: filet de
              securite sous 360px, ou meme des onglets resserres ne tiennent
              pas sur une ligne. Mieux vaut deux lignes qu'un libelle coupe. */}
          <div className="inline-flex max-w-full flex-wrap gap-[3px] rounded-full border border-trait bg-gris p-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPeriod('monthly')}
              aria-pressed={effectivePeriod === 'monthly'}
              className={cn(PILL, effectivePeriod === 'monthly' ? PILL_ON : PILL_OFF)}
            >
              {t('billing.monthly')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPeriod('yearly')}
              aria-pressed={effectivePeriod === 'yearly'}
              className={cn(PILL, effectivePeriod === 'yearly' ? PILL_ON : PILL_OFF)}
            >
              {t('billing.yearly')}
              <span className="ml-1.5 text-xs font-bold">{t('billing.yearlyDiscount')}</span>
            </Button>
          </div>
          <p className="mt-3 max-w-[40ch] text-balance text-sm text-encre/60 dark:text-white/60">
            {t('billing.noCommitment')}
          </p>
        </div>
      }
    />
  );
}
