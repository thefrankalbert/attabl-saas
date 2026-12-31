'use client';

import { ArrowRight01Icon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BoutonGeste } from './BoutonGeste';
import { aTraiter, type Client } from './client';
import { useEspace } from './contexte';
import { Carte, FILET, Illisible, Initiales, PETIT, TitreCarte } from './morceaux';
import { useMots } from './use-mots';

const MONTRES = 5;

const tonDe = (c: Client) => {
  if (c.etat === 'impaye') return 'text-status-error';
  return c.due.closed ? 'text-app-text-muted' : 'text-status-warning';
};

/** Ce qui attend une decision, avec son geste. Le reste est dans Echeances. */
export function ATraiter({ clients, lus }: { clients: Client[]; lus: boolean }) {
  const { t, raison } = useMots();
  const { aller, ouvrirFiche } = useEspace();
  const liste = aTraiter(clients);
  return (
    <Carte className="flex flex-col max-xl:order-1 xl:col-span-5">
      <TitreCarte
        aside={
          liste.length > 0 && (
            <span className="rounded-md bg-status-error-bg px-1.5 py-0.5 text-xs font-medium tabular-nums text-status-error max-md:text-[13px]">
              {liste.length}
            </span>
          )
        }
      >
        {t('aTraiter.titre')}
      </TitreCarte>
      {!lus && <Illisible quoi={t('illisible.echeances')} className="px-4 pb-4" />}
      {lus && liste.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 py-8 text-center">
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            className="mb-1 size-7 text-status-success"
            aria-hidden
          />
          <p className="text-sm font-medium">{t('aTraiter.rien')}</p>
          <p className={cn('text-app-text-muted', PETIT)}>{t('aTraiter.rienDetail')}</p>
        </div>
      )}
      {liste.length > 0 && (
        <ul
          className={cn(
            'flex flex-1 flex-col gap-1 px-2 pb-2',
            liste.length >= MONTRES && 'justify-between',
          )}
        >
          {liste.slice(0, MONTRES).map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 rounded-lg border border-foreground/[0.07] bg-foreground/[0.02] px-2.5 py-1 dark:border-foreground/[0.05] dark:bg-foreground/[0.025] max-md:py-1.5"
            >
              <Initiales nom={c.nom} />
              <Button
                variant="ghost"
                onClick={() => ouvrirFiche(c.id)}
                className="h-auto min-w-0 flex-1 flex-col items-start gap-0 whitespace-normal p-0 text-left hover:bg-transparent max-md:min-h-11 max-md:justify-center"
              >
                <span
                  className="w-full text-[13px] font-medium leading-[1.45] text-app-text max-md:text-[15px] max-md:leading-5 md:truncate"
                  title={c.nom}
                  data-troncature-voulue=""
                >
                  {c.nom}
                </span>
                <span className={cn('w-full font-normal md:truncate', PETIT, tonDe(c))}>
                  {raison(c)}
                </span>
              </Button>
              <BoutonGeste client={c} />
            </li>
          ))}
        </ul>
      )}
      {liste.length > MONTRES && (
        <div className={cn('border-t px-2 py-1', FILET)}>
          <Button
            variant="ghost"
            onClick={() => aller('echeances')}
            className="h-8 w-full gap-1 text-xs font-normal text-app-text-secondary max-md:h-11 max-md:text-[13px]"
          >
            {t('aTraiter.suite', { nombre: liste.length - MONTRES })}
            <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
          </Button>
        </div>
      )}
    </Carte>
  );
}
