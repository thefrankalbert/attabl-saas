'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { receivedAmount, receivedAt, type ClientPayment } from '@/services/client-history.service';
import { Carte, FILET, Illisible, Montant, PETIT, TitreCarte } from './morceaux';
import { totalPaye } from './total-paye';
import type { Historique } from './use-historique';
import { useMots } from './use-mots';

const MONTRES = 6;

/** Tous ses paiements hors carte, le plus recent d'abord. */
export function FichePaiements({ historique }: { historique: Historique }) {
  const { t } = useMots();
  const [tous, setTous] = useState(false);
  const paiements = typeof historique === 'string' ? [] : historique.payments;
  const visibles = tous ? paiements : paiements.slice(0, MONTRES);
  const reste = paiements.length - visibles.length;
  return (
    <Carte>
      <TitreCarte
        aside={
          paiements.length > 0 && (
            <span className={cn('font-mono text-app-text-muted', PETIT)}>
              {t('fiche.nombre', { nombre: paiements.length })},{' '}
              {totalPaye(paiements).map((s, i) => (
                <span key={s.devise}>
                  {i > 0 && ' + '}
                  <Montant montant={s.montant} devise={s.devise} className="" />
                </span>
              ))}
            </span>
          )
        }
      >
        {t('menu.paiements')}
      </TitreCarte>
      {historique === 'en_cours' && (
        <div className="space-y-2 px-4 pb-4" aria-label={t('fiche.lecture')} role="status">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )}
      {historique === 'rate' && (
        <Illisible quoi={t('illisible.historique')} className="px-4 pb-4" />
      )}
      {typeof historique !== 'string' && paiements.length === 0 && (
        <p className={cn('px-4 pb-4 text-app-text-muted', PETIT)}>{t('fiche.sansPaiement')}</p>
      )}
      {visibles.length > 0 && (
        <ul className="px-4 pb-2">
          <li
            aria-hidden
            className="flex h-8 items-center gap-3 text-xs font-medium uppercase tracking-wider text-app-text-muted max-sm:hidden"
          >
            <span className="w-24">{t('fiche.colonnes.recu')}</span>
            <span className="w-28">{t('fiche.colonnes.somme')}</span>
            <span className="w-28">{t('fiche.colonnes.moyen')}</span>
            <span className="flex-1 whitespace-nowrap text-right">
              {t('fiche.colonnes.periode')}
            </span>
          </li>
          {visibles.map((p) => (
            <LignePaiement key={p.id} p={p} />
          ))}
          {reste > 0 && (
            <li className={cn('border-t py-1', FILET)}>
              <Button
                variant="ghost"
                onClick={() => setTous(true)}
                className="h-9 w-full text-xs font-normal max-md:h-11 max-md:text-[13px]"
              >
                {t('fiche.autresPaiements', { nombre: reste })}
              </Button>
            </li>
          )}
        </ul>
      )}
    </Carte>
  );
}

function LignePaiement({ p }: { p: ClientPayment }) {
  const { t, day, moyen } = useMots();
  const nom = moyen(p.payment_method ?? p.operator);
  const parQuoi = nom.charAt(0).toUpperCase() + nom.slice(1);
  const periode =
    p.period_start && p.period_end
      ? t('fiche.duAu', { debut: day(p.period_start), fin: day(p.period_end) })
      : t('periode.inconnue');
  return (
    <li
      title={t('fiche.reference', { reference: p.transaction_ref })}
      className={cn(
        'flex min-h-13 items-center gap-3 border-t py-2 text-[13px] max-sm:text-sm',
        FILET,
      )}
    >
      <span className="w-24 shrink-0 text-app-text-secondary max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
        {day(receivedAt(p), true)}
        <span className="block text-[13px] text-app-text-muted sm:hidden">
          {parQuoi}, {periode}
        </span>
      </span>
      <span className="w-28 whitespace-nowrap font-medium tabular-nums max-sm:w-auto">
        <Montant
          montant={receivedAmount(p)}
          devise={p.currency}
          className="ml-[3.6px] text-xs font-normal text-app-text-muted max-md:text-[13px]"
        />
      </span>
      <span className="w-28 whitespace-nowrap text-app-text-secondary max-sm:hidden">
        {parQuoi}
      </span>
      <span className="flex-1 whitespace-nowrap text-right font-mono text-xs text-app-text-muted max-sm:hidden">
        {periode}
      </span>
    </li>
  );
}
