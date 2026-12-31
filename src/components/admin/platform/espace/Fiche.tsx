'use client';

import { cn } from '@/lib/utils';
import { movementsOf } from '@/services/client-history.service';
import type { Client } from './client';
import { useEspace } from './contexte';
import { EnteteFiche } from './EnteteFiche';
import { FicheContact } from './FicheContact';
import { FicheMouvements } from './FicheMouvements';
import { FichePaiements } from './FichePaiements';
import { FichePeriode, ProchainPaiement } from './FichePeriode';
import { useHistorique } from './use-historique';

/** Tout ce que la console sait d'un client, et tous ses gestes. */
export function Fiche({
  client,
  dernierLien,
  onRetour,
  onRenvoyer,
}: {
  client: Client;
  /** Compte pas encore active : date du dernier lien envoye. */
  dernierLien: string | undefined;
  onRetour: () => void;
  onRenvoyer: () => void;
}) {
  const { now, pending } = useEspace();
  const historique = useHistorique(client.id, now);
  const lu = typeof historique === 'string' ? historique : null;
  return (
    <div
      aria-busy={pending}
      className={cn(
        'flex flex-col gap-3 p-4 transition-opacity md:gap-4 md:p-5',
        pending && 'opacity-60',
      )}
    >
      <EnteteFiche
        client={client}
        dernierLien={dernierLien}
        onRetour={onRetour}
        onRenvoyer={onRenvoyer}
      />
      <div className="grid items-start gap-3 md:gap-4 lg:grid-cols-12">
        <div className="grid min-w-0 gap-3 md:gap-4 lg:col-span-8">
          <FichePeriode client={client} historique={historique} />
          <FichePaiements historique={historique} />
        </div>
        <div className="grid min-w-0 gap-3 md:gap-4 lg:col-span-4">
          <ProchainPaiement client={client} />
          <FicheContact client={client} />
          <FicheMouvements
            mouvements={
              typeof historique === 'string' ? null : movementsOf(client.tenant, historique)
            }
            etat={lu}
          />
        </div>
      </div>
    </div>
  );
}
