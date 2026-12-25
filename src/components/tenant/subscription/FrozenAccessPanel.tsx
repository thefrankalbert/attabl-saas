'use client';

import { useLocale, useTimeZone, useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { ExportFormatButtons } from '@/components/admin/shared/ExportFormatButtons';
import { useBillingExport } from '@/hooks/useBillingExport';

interface FrozenAccessPanelProps {
  /** Le gel vient de la fin de l'essai (et non d'un impaye, d'un litige...). */
  trialEnded: boolean;
  /** Fin de la fenetre d'export (ISO), `null` hors fenetre ou sans droit de payer. */
  exportUntil: string | null;
  /** Paiement par Orange Money ouvert : le texte ne parle plus de carte. */
  orangeMoney?: boolean;
}

/**
 * Ecran de gel, en tete de la page abonnement: ce qui s'est passe, que les
 * donnees sont intactes, et comment repartir (payer par carte). Pendant les
 * 3 jours qui suivent le gel d'un essai, le proprietaire telecharge aussi ses
 * commandes et sa carte (GET /api/billing/export), en PDF ou en CSV.
 */
export function FrozenAccessPanel({
  trialEnded,
  exportUntil,
  orangeMoney = false,
}: FrozenAccessPanelProps) {
  const t = useTranslations('admin');
  const tBilling = useTranslations('billingExport');
  const locale = useLocale();
  const timeZone = useTimeZone();
  const { toast } = useToast();
  const { pending, run } = useBillingExport();
  const until = exportUntil
    ? new Date(exportUntil).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone })
    : null;

  return (
    <Card className="mt-4 shrink-0 border-status-error/20 bg-status-error-bg">
      <CardContent className="p-4 sm:p-5">
        <h2 className="text-base font-semibold text-app-text">
          {t(trialEnded ? 'subscription.frozenTrialTitle' : 'subscription.frozenTitle')}
        </h2>
        <p className="mt-1 text-sm text-app-text-secondary">
          {t(orangeMoney ? 'subscription.orangeMoney.frozenBody' : 'subscription.frozenBody')}
        </p>
        {until && (
          <>
            <p className="mt-4 text-sm text-app-text-secondary">
              {t('subscription.exportLine', { date: until })}
            </p>
            <div className="mt-3 flex flex-col gap-3">
              {(['orders', 'menu'] as const).map((kind) => {
                const label = t(
                  kind === 'orders' ? 'subscription.exportOrders' : 'subscription.exportMenu',
                );
                return (
                  <div key={kind} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-app-text">{label}</span>
                    <ExportFormatButtons
                      label={label}
                      busy={pending?.kind === kind ? pending.format : null}
                      disabled={pending !== null}
                      onExport={async (format) => {
                        const outcome = await run(kind, format);
                        if (outcome !== 'ok') {
                          toast({
                            title:
                              outcome === 'too_large'
                                ? tBilling('pdfTooLarge')
                                : t('subscription.exportFailed'),
                            variant: 'destructive',
                          });
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
