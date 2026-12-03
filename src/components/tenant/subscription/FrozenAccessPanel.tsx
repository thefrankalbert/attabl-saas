'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FrozenAccessPanelProps {
  /** Le gel vient de la fin de l'essai (et non d'un impaye, d'un litige...). */
  trialEnded: boolean;
  /** Fin de la fenetre d'export (ISO), `null` hors fenetre ou sans droit de payer. */
  exportUntil: string | null;
}

/**
 * Ecran de gel, en tete de la page abonnement: ce qui s'est passe, que les
 * donnees sont intactes, et comment repartir (payer par carte). Pendant les
 * 3 jours qui suivent le gel d'un essai, le proprietaire telecharge aussi ses
 * commandes et sa carte (GET /api/billing/export).
 */
export function FrozenAccessPanel({ trialEnded, exportUntil }: FrozenAccessPanelProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const until = exportUntil
    ? new Date(exportUntil).toLocaleDateString(locale, { day: 'numeric', month: 'long' })
    : null;

  return (
    <section className="mt-5 shrink-0 rounded-2xl border border-status-error/20 bg-status-error/5 p-5 sm:p-6">
      <h2 className="text-base font-semibold text-app-text">
        {t(trialEnded ? 'subscription.frozenTrialTitle' : 'subscription.frozenTitle')}
      </h2>
      <p className="mt-1 text-sm text-app-text-secondary">{t('subscription.frozenBody')}</p>
      {until && (
        <>
          <p className="mt-4 text-sm text-app-text-secondary">
            {t('subscription.exportLine', { date: until })}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Button
              asChild
              variant="outline"
              className="h-11 rounded-lg px-4 text-sm font-semibold"
            >
              <a href="/api/billing/export?type=orders" download>
                <Download className="h-4 w-4" />
                {t('subscription.exportOrders')}
              </a>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-11 rounded-lg px-4 text-sm font-semibold"
            >
              <a href="/api/billing/export?type=menu" download>
                <Download className="h-4 w-4" />
                {t('subscription.exportMenu')}
              </a>
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
