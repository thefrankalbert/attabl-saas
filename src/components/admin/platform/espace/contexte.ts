'use client';

import { createContext, useContext } from 'react';
import type { DueGesture } from '../due-dates/RowMenu';
import type { Client } from './clients';

export const VUES = ['vue', 'clients', 'echeances', 'paiements', 'reglages'] as const;
export type VueId = (typeof VUES)[number];

export interface Espace {
  /** Heure du rendu serveur : aucun calcul ne depend de l'horloge du navigateur. */
  now: number;
  /** Une action ou une relecture est en cours. */
  pending: boolean;
  aller: (vue: VueId) => void;
  ouvrirFiche: (id: string) => void;
  onGeste: (client: Client, geste: DueGesture) => void;
  /** Relire les donnees du serveur. */
  relire: () => void;
}

const EspaceContexte = createContext<Espace | null>(null);
export const EspaceProvider = EspaceContexte.Provider;

export function useEspace(): Espace {
  const espace = useContext(EspaceContexte);
  if (!espace) throw new Error('useEspace hors de la console');
  return espace;
}
