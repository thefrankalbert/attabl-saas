'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { mainGesture } from '../due-dates/presentation';
import type { Client } from './client';
import { useEspace } from './contexte';
import { DISCRET } from './morceaux';
import { useMots } from './use-mots';

/** Le geste principal d'un client, le meme partout. Rien a faire : on ouvre sa fiche. */
export function BoutonGeste({
  client,
  court = false,
  className,
}: {
  client: Client;
  /** "Rouvrir" sans "l'essai", la ou aucun restaurant bloque ne figure. */
  court?: boolean;
  className?: string;
}) {
  const { onGeste, ouvrirFiche, pending, now } = useEspace();
  const { t, td } = useMots();
  const geste = mainGesture(client.due, client.tenant, now);
  const mot = geste ? td(`actions.${geste.key}`) : t('voirFiche');
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={geste !== null && pending}
      aria-label={t('gestePour', { geste: mot, nom: client.nom })}
      onClick={() => (geste ? onGeste(client, geste.gesture) : ouvrirFiche(client.id))}
      className={cn(
        DISCRET,
        'h-8 shrink-0 px-2.5 text-xs max-md:h-11 max-md:text-[13px]',
        className,
      )}
    >
      {court && geste?.key === 'reopen' ? td('actions.reactivate') : mot}
    </Button>
  );
}
