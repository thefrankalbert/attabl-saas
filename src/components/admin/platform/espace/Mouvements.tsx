'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Movement, MovementKind } from '@/services/platform-dashboard.service';
import { useEspace } from './contexte';
import { FILET, Montant, PETIT } from './morceaux';
import { useMots } from './use-mots';

export const TONS: Record<MovementKind, string> = {
  payment: 'text-status-success',
  kept_open: 'text-app-text-muted',
  blocked: 'text-status-error',
  unblocked: 'text-status-success',
  trashed: 'text-status-error',
  restored: 'text-app-text-muted',
  arrived: 'text-app-text/50',
};

/** Ce qu'un mouvement a de precis : la somme, la date, ou ce qu'il n'a pas change. */
export function DetailMouvement({ m }: { m: Movement }) {
  const { t, day, moyen } = useMots();
  if (m.payment) {
    return (
      <>
        <Montant montant={m.payment.amount} devise={m.payment.currency} className="" />,{' '}
        {moyen(m.payment.method)}
      </>
    );
  }
  if (m.keptOpenUntil) return t('jusquAu', { date: day(m.keptOpenUntil) });
  // `trashed` ne dit pas par qui : le proprietaire ferme aussi son restaurant lui-meme.
  if (m.kind === 'blocked') return t('parVous');
  return m.stillClosed ? t('resteFerme') : null;
}

/** Un mouvement dont `DetailMouvement` dit quelque chose. */
export const aDetail = (m: Movement) =>
  !!m.payment || !!m.keptOpenUntil || m.stillClosed || m.kind === 'blocked';

/** Les mouvements en lignes. Un nom s'ouvre quand le restaurant est encore la. */
export function ListeMouvements({
  mouvements,
  connus,
  detaille = false,
}: {
  mouvements: Movement[];
  connus: Set<string>;
  /** Au telephone aussi, la somme et le moyen sous le mouvement. */
  detaille?: boolean;
}) {
  const { t, moment } = useMots();
  const { ouvrirFiche } = useEspace();
  return (
    <ul className="px-4 pb-2">
      {mouvements.map((m) => {
        const nom = m.tenantName ?? t('restaurantInconnu');
        const ouvrable = connus.has(m.tenantId);
        return (
          <li
            key={`${m.kind}-${m.tenantId}-${m.at}`}
            className={cn(
              'flex h-9 items-center gap-3 border-t text-[13px] max-sm:h-12',
              detaille && 'max-sm:h-auto max-sm:flex-wrap max-sm:gap-y-0 max-sm:pb-2.5',
              detaille && !ouvrable && 'max-sm:pt-2.5',
              FILET,
            )}
          >
            <span className={cn('w-14 shrink-0 font-mono text-app-text-muted', PETIT)}>
              {moment(m.at)}
            </span>
            <span
              className={cn('size-1.5 shrink-0 rounded-full bg-current', TONS[m.kind])}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate max-md:flex max-md:items-center">
              {ouvrable ? (
                <Button
                  variant="link"
                  onClick={() => ouvrirFiche(m.tenantId)}
                  className="h-auto min-w-0 shrink justify-start whitespace-nowrap p-0 text-[13px] font-medium leading-[inherit] text-app-text max-md:min-h-11 max-md:text-sm md:inline-block md:h-[1lh] md:align-top"
                >
                  <span className="max-md:truncate" title={nom} data-troncature-voulue="">
                    {nom}
                  </span>
                </Button>
              ) : (
                <span
                  className="font-medium max-md:truncate max-md:text-sm"
                  title={nom}
                  data-troncature-voulue=""
                >
                  {nom}
                </span>
              )}
              <span className="whitespace-pre text-app-text-muted max-md:shrink-0 max-sm:hidden">
                {` · ${t(`mouvements.${m.kind}`).toLowerCase()}`}
              </span>
            </span>
            <span
              className={cn(
                'shrink-0 text-app-text-secondary tabular-nums',
                PETIT,
                // Sous le nom, aligne sur lui.
                detaille && 'max-sm:pointer-events-none max-sm:basis-full max-sm:pl-[86px]',
                // Le nom qui s'ouvre fait 44 px de haut : le vide sous lui est repris ici.
                detaille && ouvrable && 'max-sm:-mt-2',
              )}
            >
              <span className="sm:hidden">{t(`mouvements.${m.kind}`)}</span>
              <span className={cn(!detaille && 'max-sm:hidden')}>
                {detaille && aDetail(m) && (
                  <span className="whitespace-pre sm:hidden">{' · '}</span>
                )}
                <DetailMouvement m={m} />
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
