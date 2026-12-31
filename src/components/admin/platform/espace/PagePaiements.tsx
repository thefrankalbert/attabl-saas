'use client';

import { cn } from '@/lib/utils';
import type { MobileMoneyReview } from '@/services/mobile-money-review.service';
import type { Movement } from '@/services/platform-dashboard.service';
import { MobileMoneyTab } from '../MobileMoneyTab';
import type { Client } from './client';
import { Carte, Illisible, PETIT, TitreCarte } from './morceaux';
import { ListeMouvements } from './Mouvements';
import { useMots } from './use-mots';

/** Orange Money a regarder d'abord, puis tout ce qui vient de se passer. */
export function PagePaiements({
  review,
  renderedAt,
  mouvements,
  clients,
}: {
  review: MobileMoneyReview | null;
  renderedAt: string;
  mouvements: Movement[] | null;
  clients: Client[];
}) {
  const { t } = useMots();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-4 md:gap-4 md:p-5">
      {review ? (
        <MobileMoneyTab review={review} renderedAt={renderedAt} />
      ) : (
        <Carte className="p-4">
          <Illisible quoi={t('illisible.paiements')} />
        </Carte>
      )}
      <Carte>
        <TitreCarte
          aside={
            <span className={cn('text-app-text-muted max-sm:hidden', PETIT)}>
              {t('historiquePaiements.aide')}
            </span>
          }
        >
          {t('historiquePaiements.titre')}
        </TitreCarte>
        {!mouvements && <Illisible quoi={t('illisible.mouvements')} className="px-4 pb-4" />}
        {mouvements?.length === 0 && (
          <p className={cn('px-4 pb-4 text-app-text-muted', PETIT)}>{t('mouvements.vide')}</p>
        )}
        {!!mouvements?.length && (
          <ListeMouvements
            detaille
            mouvements={mouvements}
            connus={new Set(clients.map((c) => c.id))}
          />
        )}
      </Carte>
    </div>
  );
}
