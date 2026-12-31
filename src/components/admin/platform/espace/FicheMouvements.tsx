'use client';

import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { Movement } from '@/services/platform-dashboard.service';
import { Carte, Illisible, PETIT, TitreCarte } from './morceaux';
import { DetailMouvement, TONS } from './Mouvements';
import { useMots } from './use-mots';

/** Ce qui s'est passe pour ce client, le plus recent d'abord. */
export function FicheMouvements({
  mouvements,
  etat,
}: {
  mouvements: Movement[] | null;
  etat: 'en_cours' | 'rate' | null;
}) {
  const { t, day } = useMots();
  return (
    <Carte>
      <TitreCarte>{t('fiche.mouvements')}</TitreCarte>
      {etat === 'en_cours' && (
        <div className="space-y-2 px-4 pb-4" aria-label={t('fiche.lecture')} role="status">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-8 w-2/3" />
        </div>
      )}
      {etat === 'rate' && <Illisible quoi={t('illisible.mouvements')} className="px-4 pb-4" />}
      {mouvements && (
        <ol className="relative mx-4 mb-4 space-y-3 border-l border-foreground/[0.12] pl-5 dark:border-foreground/[0.08]">
          {mouvements.map((m) => (
            <li key={`${m.kind}-${m.at}`} className="relative">
              <span
                className={cn(
                  'absolute -left-[24.5px] top-1.5 size-2 rounded-full bg-current ring-4 ring-app-card',
                  TONS[m.kind],
                )}
                aria-hidden
              />
              <p className="text-[13px] font-medium max-md:text-sm">{t(`mouvements.${m.kind}`)}</p>
              <p className={cn('text-app-text-muted', PETIT)}>
                <span className="font-mono">{day(m.at)}</span>
                <Suite m={m} />
              </p>
            </li>
          ))}
        </ol>
      )}
    </Carte>
  );
}

/** " · 39 000 FCFA, especes" : rien si le mouvement n'a pas de detail. */
function Suite({ m }: { m: Movement }) {
  const { t } = useMots();
  if (m.kind === 'arrived') return <> · {t('fiche.essaiOffert')}</>;
  if (m.kind === 'restored' || m.kind === 'unblocked') {
    return m.stillClosed ? <> · {t('resteFerme')}</> : null;
  }
  return (
    <>
      {' · '}
      <DetailMouvement m={m} />
    </>
  );
}
