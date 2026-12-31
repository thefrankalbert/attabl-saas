'use client';

import { useEffect, useState } from 'react';
import { actionGetClientHistory } from '@/app/actions/mobile-money-admin';
import type { ClientHistory } from '@/services/client-history.service';
import { useEspace } from './contexte';

/** `en_cours` et `rate` se disent a l'ecran : un historique absent n'est pas "aucun paiement". */
export type Historique = ClientHistory | 'en_cours' | 'rate';

/** Relu a chaque ouverture de fiche et apres chaque geste (`now` change avec le rendu serveur). */
export function useHistorique(tenantId: string, now: number): Historique {
  const { reverifiable } = useEspace();
  const cle = `${tenantId}-${now}`;
  const [lu, setLu] = useState<{ cle: string; valeur: ClientHistory | 'rate' } | null>(null);

  useEffect(() => {
    let actif = true;
    reverifiable(() => actionGetClientHistory(tenantId))
      .then((res) => res.history ?? 'rate')
      .catch(() => 'rate' as const)
      .then((valeur) => actif && setLu({ cle, valeur }));
    return () => {
      actif = false;
    };
  }, [tenantId, cle, reverifiable]);

  return lu?.cle === cle ? lu.valeur : 'en_cours';
}
