'use client';

import { useQuery } from '@tanstack/react-query';
import {
  actionGetMyCash,
  actionListCashSessions,
  actionPreviewCash,
} from '@/app/actions/cash-session';
import { actionHasMyCode } from '@/app/actions/manager-code';
import type { CashierView, CashPreview, CashSessionRow } from '@/services/cash-session.service';

/** Cles de cache de l'ecran de caisse, invalidees apres chaque geste. */
export const cashKeys = {
  all: (tenantId: string) => ['cash-register', tenantId] as const,
  mine: (tenantId: string) => ['cash-register', tenantId, 'mine'] as const,
  preview: (tenantId: string, sessionId: string) =>
    ['cash-register', tenantId, 'preview', sessionId] as const,
  history: (tenantId: string) => ['cash-register', tenantId, 'history'] as const,
  code: (tenantId: string) => ['cash-register', tenantId, 'code'] as const,
};

/** Etat de la caisse vu par le caissier (jamais l'attendu). */
export function useMyCash(tenantId: string, enabled: boolean) {
  return useQuery<CashierView>({
    queryKey: cashKeys.mine(tenantId),
    enabled,
    // Un autre appareil a pu cloturer puis rouvrir : relu a chaque ouverture.
    staleTime: 0,
    queryFn: async () => {
      const res = await actionGetMyCash(tenantId);
      if (!res.success) throw new Error(res.error);
      return res.view;
    },
  });
}

/** Apercu du gerant pour la session en cours. */
export function useCashPreview(tenantId: string, sessionId: string | null, enabled: boolean) {
  return useQuery<CashPreview>({
    queryKey: cashKeys.preview(tenantId, sessionId ?? 'none'),
    enabled: enabled && !!sessionId,
    // Une vente change l'attendu sans invalider ce cache : relu a chaque ouverture.
    staleTime: 0,
    queryFn: async () => {
      const res = await actionPreviewCash(tenantId, sessionId as string);
      if (!res.success) throw new Error(res.error);
      return res.preview;
    },
  });
}

/** Historique des sessions (gerant). */
export function useCashHistory(tenantId: string, enabled: boolean) {
  return useQuery<CashSessionRow[]>({
    queryKey: cashKeys.history(tenantId),
    enabled,
    staleTime: 0,
    queryFn: async () => {
      const res = await actionListCashSessions(tenantId);
      if (!res.success) throw new Error(res.error);
      return res.sessions;
    },
  });
}

/** Le membre a-t-il un code de validation ? */
export function useHasMyCode(tenantId: string, enabled: boolean) {
  return useQuery<boolean>({
    queryKey: cashKeys.code(tenantId),
    enabled,
    queryFn: async () => {
      const res = await actionHasMyCode(tenantId);
      if (!res.success) throw new Error(res.error);
      return res.defined;
    },
  });
}
