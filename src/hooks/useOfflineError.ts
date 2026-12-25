'use client';

import { useEffect, useState } from 'react';
import { logger } from '@/lib/logger';

/**
 * Pour les ecrans d'erreur : vrai quand l'erreur est survenue sans reseau (une
 * navigation ou un rechargement hors ligne). L'ecran le dit alors, ne la signale
 * pas comme une panne du serveur, et la page se recharge au retour du reseau.
 *
 * Fige au montage : une vraie erreur vue en ligne ne recharge jamais toute seule.
 */
export function useOfflineError(error: Error): boolean {
  // `=== false` : cote serveur, Node a un `navigator` sans `onLine`.
  const [offline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);

  useEffect(() => {
    if (!offline) return;
    logger.warn('Error screen shown while offline', { message: error.message });
    // Une fenetre ouverte a cote de l'ecran d'erreur (Reglages de l'admin) peut
    // porter une saisie : "Reessayer" reste alors un geste.
    const reload = () => {
      if (!document.querySelector('[role="dialog"]')) window.location.reload();
    };
    window.addEventListener('online', reload);
    // Revenu entre le rendu et l'abonnement : l'evenement est deja passe.
    if (navigator.onLine) reload();
    return () => window.removeEventListener('online', reload);
  }, [offline, error]);

  return offline;
}
