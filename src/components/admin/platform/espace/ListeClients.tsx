'use client';

import { ArrowRight01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BoutonGeste } from './BoutonGeste';
import { partRestante, type Client } from './client';
import { useEspace } from './contexte';
import { EtatBadge, FILET, Initiales, Periode, PETIT } from './morceaux';
import { useMots } from './use-mots';

/** Telephone et tablette : une ligne par client. Toucher la ligne ouvre la fiche. */
export function ListeClients({
  clients,
  montres,
  enAttente,
  onSuite,
}: {
  clients: Client[];
  montres: number;
  enAttente: Record<string, string>;
  onSuite: () => void;
}) {
  const { t } = useMots();
  const visibles = clients.slice(0, montres);
  return (
    <>
      <ul>
        {visibles.map((c) => (
          <Ligne key={c.id} client={c} enAttente={c.id in enAttente} />
        ))}
      </ul>
      <div
        className={cn(
          'flex min-h-14 items-center justify-between border-t py-1.5 pl-4 pr-1.5',
          FILET,
        )}
      >
        <span className={cn('font-mono text-app-text-muted', PETIT)} aria-live="polite">
          {t('liste.surTotal', { nombre: visibles.length, total: clients.length })}
        </span>
        {visibles.length < clients.length && (
          <Button
            variant="ghost"
            onClick={onSuite}
            className="h-11 gap-1 text-[13px] text-app-text"
          >
            {t('liste.suite')} <HugeiconsIcon icon={ArrowRight01Icon} />
          </Button>
        )}
      </div>
    </>
  );
}

function Ligne({ client, enAttente }: { client: Client; enAttente: boolean }) {
  const { t, delai, periode, planName } = useMots();
  const { now, ouvrirFiche } = useEspace();
  const impaye = client.etat === 'impaye';
  const fin = periode(client);
  const formule = planName(client.tenant.subscription_plan);
  const detail = impaye ? fin : `${formule} · ${fin.charAt(0).toLowerCase()}${fin.slice(1)}`;
  return (
    <li className={cn('flex items-center gap-2 border-t pr-3 first:border-t-0', FILET)}>
      <Button
        variant="ghost"
        onClick={() => ouvrirFiche(client.id)}
        className="h-auto min-w-0 flex-1 justify-start gap-3 whitespace-normal rounded-none py-3 pl-3 pr-0 text-left font-normal hover:bg-transparent"
      >
        <Initiales nom={client.nom} className="size-9" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words text-[15px] font-medium leading-5 text-app-text">
              {client.nom}
            </span>
            <EtatBadge etat={client.etat} />
          </span>
          <span className={cn('mt-1 flex items-baseline justify-between gap-2', PETIT)}>
            <span className="truncate text-app-text-muted">
              {enAttente ? (
                <span className="text-status-warning">{t('liste.activation')}</span>
              ) : (
                detail
              )}
            </span>
            <span
              className={cn(
                'shrink-0 font-mono',
                impaye ? 'text-status-error' : 'text-app-text-secondary',
              )}
            >
              {delai(client, true)}
            </span>
          </span>
          <Periode restant={partRestante(client, now)} className="mt-2" />
        </span>
      </Button>
      {impaye && <BoutonGeste client={client} className="h-11 px-2 text-[13px]" />}
    </li>
  );
}
