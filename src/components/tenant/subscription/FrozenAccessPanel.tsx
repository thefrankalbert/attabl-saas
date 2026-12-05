'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';

interface FrozenAccessPanelProps {
  /** Le gel vient de la fin de l'essai (et non d'un impaye, d'un litige...). */
  trialEnded: boolean;
  /** Fin de la fenetre d'export (ISO), `null` hors fenetre ou sans droit de payer. */
  exportUntil: string | null;
}

type ExportKind = 'orders' | 'menu';

/**
 * Ecran de gel, en tete de la page abonnement: ce qui s'est passe, que les
 * donnees sont intactes, et comment repartir (payer par carte). Pendant les
 * 3 jours qui suivent le gel d'un essai, le proprietaire telecharge aussi ses
 * commandes et sa carte (GET /api/billing/export).
 */
export function FrozenAccessPanel({ trialEnded, exportUntil }: FrozenAccessPanelProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const { toast } = useToast();
  const [pending, setPending] = useState<ExportKind | null>(null);
  const until = exportUntil
    ? new Date(exportUntil).toLocaleDateString(locale, { day: 'numeric', month: 'long' })
    : null;

  // Par fetch: un refus (403, 429...) donne un message, jamais un fichier
  // "telecharge" qui contiendrait la reponse d'erreur.
  async function download(kind: ExportKind) {
    setPending(kind);
    try {
      const res = await fetch(`/api/billing/export?type=${kind}`);
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download =
        /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
        `${kind}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: t('subscription.exportFailed'), variant: 'destructive' });
    } finally {
      setPending(null);
    }
  }

  return (
    <Card className="mt-4 shrink-0 border-status-error/20 bg-status-error-bg">
      <CardContent className="p-4 sm:p-5">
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
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() => void download('orders')}
              >
                <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} size={16} />
                {t('subscription.exportOrders')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() => void download('menu')}
              >
                <HugeiconsIcon icon={Download01Icon} strokeWidth={1.5} size={16} />
                {t('subscription.exportMenu')}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
