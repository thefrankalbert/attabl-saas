'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/ui/use-toast';

// Une photo choisie n'est envoyee qu'au clic sur "Appliquer" du recadrage. Tant
// que le recadrage est ouvert (ou l'envoi en cours), enregistrer le formulaire
// perdait la photo en silence (defaut 15, 18/12). Chaque ImageUpload occupe se
// declare ici; un formulaire interroge ce compteur avant d'enregistrer.
// ponytail: compteur de module, un seul formulaire admin s'enregistre a la fois.
let pendingCount = 0;

export function markImageUploadPending(): () => void {
  pendingCount += 1;
  return () => {
    pendingCount -= 1;
  };
}

/** Renvoie une garde: true (et un message) si une photo attend encore son recadrage. */
export function usePendingPhotoGuard(): () => boolean {
  const { toast } = useToast();
  const tc = useTranslations('common');
  return useCallback(() => {
    if (pendingCount === 0) return false;
    toast({ title: tc('photoCropPending'), variant: 'destructive' });
    return true;
  }, [toast, tc]);
}
