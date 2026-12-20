import { useLocale, useTranslations } from 'next-intl';
import { approxPricePerDay } from '@/lib/billing/pricing';

/**
 * Prix d'une offre, meme format partout: le mois en grand, le jour en petit
 * dessous. `null` = sur devis. L'unite reste sur sa propre ligne pour que les
 * colonnes voisines gardent les memes hauteurs, quel que soit le montant.
 */
export function PlanPrice({ monthly, note }: { monthly: number | null; note?: string }) {
  const t = useTranslations('marketing.pricing');
  const fmt = new Intl.NumberFormat(useLocale());

  return (
    <div>
      <p className="font-titre text-[44px] leading-none">
        {monthly === null ? t('customPrice') : fmt.format(monthly)}
      </p>
      {monthly !== null && (
        <>
          <p className="mt-1 text-sm opacity-60">
            {t('priceSuffix')}
            {note ? `, ${note}` : null}
          </p>
          <p className="mt-2 text-sm">
            {t('perDay', { amount: fmt.format(approxPricePerDay(monthly)) })}
          </p>
        </>
      )}
    </div>
  );
}
