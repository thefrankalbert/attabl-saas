'use client';

import { useCallback, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { actionSavePlanPositions } from '@/app/actions/table-plan';
import { PLAN_POSITION_MAX } from '@/lib/validations/table-plan.schema';
import { logger } from '@/lib/logger';

export interface PlanPosition {
  x: number;
  y: number;
}

export type PlanPositions = Record<string, PlanPosition>;

/** Autre appareil : la disposition suit sans recharger la page. */
const REFRESH_MS = 30_000;

/** Ancienne disposition, propre a ce navigateur. Reprise au premier enregistrement. */
function legacyKey(tenantId: string, zoneId: string): string {
  return `attabl:service-plan:${tenantId}:${zoneId}`;
}

/** La base refuse ce qui sort du plan : une seule valeur bloquerait toute la reprise. */
function clamp(value: unknown): number {
  return Math.min(PLAN_POSITION_MAX, Math.max(0, Math.round(Number(value))));
}

function readLegacy(tenantId: string, zoneId: string): PlanPositions {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(legacyKey(tenantId, zoneId)) ?? '{}',
    );
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, Partial<PlanPosition> | null>).flatMap(([id, p]) =>
        Number.isFinite(p?.x) && Number.isFinite(p?.y)
          ? [[id, { x: clamp(p?.x), y: clamp(p?.y) }]]
          : [],
      ),
    );
  } catch {
    return {};
  }
}

function forgetLegacy(tenantId: string, zoneId: string): void {
  try {
    window.localStorage.removeItem(legacyKey(tenantId, zoneId));
  } catch {
    // stockage indisponible : rien a oublier
  }
}

type PlanChanges = Record<string, PlanPosition | null>;

function samePlace(a: PlanPosition | null, b: PlanPosition | null): boolean {
  return a?.x === b?.x && a?.y === b?.y;
}

function applyChanges(positions: PlanPositions, changes: PlanChanges): PlanPositions {
  return Object.fromEntries(
    Object.entries({ ...positions, ...changes }).flatMap(([id, p]) => (p ? [[id, p]] : [])),
  );
}

/** Le serveur refuse un envoi de plus de 200 tables : au-dela, plusieurs envois. */
const MAX_CHANGES = 200;

/**
 * Disposition du plan de salle d'une zone, enregistree en base et partagee entre
 * les appareils. Le cache de lecture (IndexedDB) la garde hors ligne.
 */
export function usePlanPositions({
  tenantId,
  zoneId,
  enabled,
  paused,
  onError,
}: {
  tenantId: string;
  zoneId: string | null;
  /** Le plan est affiche. */
  enabled: boolean;
  /** Disposition en cours de modification : pas de relecture sous le doigt. */
  paused: boolean;
  onError: () => void;
}) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['plan-positions', tenantId, zoneId], [tenantId, zoneId]);

  const { data, isPending, isLoading, isError } = useQuery<PlanPositions>({
    queryKey,
    enabled: enabled && !!zoneId,
    staleTime: 0,
    refetchInterval: paused ? false : REFRESH_MS,
    queryFn: async () => {
      const zone = zoneId as string;
      const { data: rows, error } = await createClient()
        .from('tables')
        .select('id, plan_x, plan_y')
        .eq('tenant_id', tenantId)
        .eq('zone_id', zone);
      if (error) throw error;
      const shared: PlanPositions = Object.fromEntries(
        rows.flatMap((r) =>
          r.plan_x === null || r.plan_y === null ? [] : [[r.id, { x: r.plan_x, y: r.plan_y }]],
        ),
      );
      // Base encore vide : disposition de ce navigateur, envoyee au premier geste.
      if (Object.keys(shared).length === 0) return readLegacy(tenantId, zone);
      // Un plan partage existe : l'ancien ne doit plus revenir, meme apres une remise a zero.
      forgetLegacy(tenantId, zone);
      return shared;
    },
  });

  // Hors ligne sans lecture prealable, l'ancienne disposition reste affichable.
  const positions = useMemo<PlanPositions>(
    () => data ?? (zoneId ? readLegacy(tenantId, zoneId) : {}),
    [data, tenantId, zoneId],
  );

  /** Enregistrements un par un, et par zone : ce que la base contient, ce qui reste a partir. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const zones = useRef(
    new Map<string, { confirmed: PlanPositions; waiting: number; failed: boolean }>(),
  );

  /** Affiche tout de suite, enregistre, puis relit la base en cas d'echec. */
  const save = useCallback(
    (changes: PlanChanges) => {
      if (!zoneId) return;
      const current = queryClient.getQueryData<PlanPositions>(queryKey) ?? {};
      const state = zones.current.get(zoneId) ?? { confirmed: current, waiting: 0, failed: false };
      if (state.waiting === 0) state.confirmed = current;
      state.waiting += 1;
      zones.current.set(zoneId, state);

      // Une relecture partie avant ce geste remettrait l'ancienne place.
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<PlanPositions>(queryKey, applyChanges(current, changes));

      queue.current = queue.current.then(async () => {
        try {
          // Lue au moment de l'envoi : elle repart tant qu'aucun envoi ne l'a portee.
          const toSend = Object.entries({
            ...changes,
            ...readLegacy(tenantId, zoneId),
            ...changes,
          });
          for (let i = 0; i < toSend.length; i += MAX_CHANGES) {
            const batch = toSend.slice(i, i + MAX_CHANGES);
            const result = await actionSavePlanPositions(
              tenantId,
              zoneId,
              batch.map(([tableId, position]) => ({ tableId, position })),
            );
            if (result.error) throw new Error(result.error);
            state.confirmed = applyChanges(state.confirmed, Object.fromEntries(batch));
          }
          forgetLegacy(tenantId, zoneId);
        } catch (error) {
          state.failed = true;
          logger.error('Failed to save floor plan positions', error);
          onError();
          // Remise en place sans attendre le reseau (hors ligne, la relecture echoue), et
          // seulement des tables de CE geste : un geste suivant peut avoir reussi.
          queryClient.setQueryData<PlanPositions>(queryKey, (shown = {}) =>
            applyChanges(
              shown,
              Object.fromEntries(
                Object.keys(changes)
                  .filter((id) => samePlace(shown[id] ?? null, changes[id]))
                  .map((id) => [id, state.confirmed[id] ?? null]),
              ),
            ),
          );
        }
        state.waiting -= 1;
        // Relue une fois tous les gestes partis, sinon elle masquerait les derniers.
        if (state.waiting === 0 && state.failed) {
          state.failed = false;
          await queryClient.invalidateQueries({ queryKey });
        }
      });
    },
    [onError, queryClient, queryKey, tenantId, zoneId],
  );

  const setPosition = useCallback(
    (tableId: string, position: PlanPosition) => save({ [tableId]: position }),
    [save],
  );

  const reset = useCallback(
    () => save(Object.fromEntries(Object.keys(positions).map((id) => [id, null]))),
    [positions, save],
  );

  return { positions, setPosition, reset, isPending, isLoading, isError };
}
