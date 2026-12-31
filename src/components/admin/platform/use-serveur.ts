'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useReverification } from '@/components/shared/mfa/ReverificationDialog';

/**
 * Appelle une action du serveur, en redemandant le code si besoin. Ne rejette jamais :
 * une reponse perdue devient `{ error }`, sinon React remplace la console par la page
 * d'erreur. `sansReponse` remplace la phrase commune.
 */
export type Reverifiable = <T extends { code?: string; error?: string }>(
  fn: () => Promise<T>,
  sansReponse?: string,
) => Promise<Partial<T>>;

/** Le seul chemin des actions de la console : `useReverification`, reseau coupe compris. */
export function useServeur() {
  const t = useTranslations('admin.platform');
  const { reverifiable: demander, dialog } = useReverification();
  const reverifiable = useCallback<Reverifiable>(
    <T extends { code?: string; error?: string }>(fn: () => Promise<T>, sansReponse?: string) =>
      // L'action a pu aboutir avant la coupure : ne jamais dire que rien n'est enregistre.
      demander(fn).catch(() => ({ error: sansReponse ?? t('sansReponse') }) as Partial<T>),
    [demander, t],
  );
  return { reverifiable, dialog };
}
