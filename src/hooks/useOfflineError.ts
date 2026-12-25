'use client';

import { useEffect, useState } from 'react';

/**
 * Pour les ecrans d'erreur : vrai quand l'erreur est survenue sans reseau (une
 * navigation ou un rechargement hors ligne). L'ecran le dit alors, ne la signale
 * pas comme une panne du serveur, et la page se recharge au retour du reseau.
 *
 * Fige au montage : une vraie erreur vue en ligne ne recharge jamais toute seule.
 */
export function useOfflineError(): boolean {
  const [offline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);

  useEffect(() => {
    if (!offline) return;
    const reload = () => window.location.reload();
    window.addEventListener('online', reload);
    // Revenu entre le rendu et l'abonnement : l'evenement est deja passe.
    if (navigator.onLine) reload();
    return () => window.removeEventListener('online', reload);
  }, [offline]);

  return offline;
}
