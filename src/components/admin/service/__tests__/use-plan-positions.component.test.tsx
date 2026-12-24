// @vitest-environment happy-dom
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, action, delay } = vi.hoisted(() => ({
  delay: { ms: 0, offline: false },
  rows: { current: [] as Array<{ id: string; plan_x: number | null; plan_y: number | null }> },
  action: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: async () => {
            const data = rows.current;
            if (delay.ms) await new Promise((resolve) => setTimeout(resolve, delay.ms));
            if (delay.offline) throw new TypeError('Failed to fetch');
            return { data, error: null };
          },
        }),
      }),
    }),
  }),
}));
vi.mock('@/app/actions/table-plan', () => ({ actionSavePlanPositions: action }));

import { usePlanPositions } from '../use-plan-positions';

const KEY = 'attabl:service-plan:t1:z1';

/** Serveur simule : enregistre vraiment les positions, sauf les reponses `false`. */
function serve(...answers: boolean[]): void {
  action.mockImplementation(
    async (_t: string, _z: string, changes: Array<{ tableId: string; position: unknown }>) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (answers.shift() === false) return { error: 'non' };
      for (const { tableId, position } of changes) {
        const p = position as { x: number; y: number } | null;
        rows.current = [
          ...rows.current.filter((r) => r.id !== tableId),
          { id: tableId, plan_x: p?.x ?? null, plan_y: p?.y ?? null },
        ];
      }
      return { success: true };
    },
  );
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function mount(onError = vi.fn(), retry: false | number = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry, retryDelay: 5, networkMode: 'offlineFirst' } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => usePlanPositions({ tenantId: 't1', zoneId: 'z1', enabled: true, paused: true, onError }),
    { wrapper },
  );
  return { ...view, client };
}

describe('disposition du plan de salle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    rows.current = [];
    delay.ms = 0;
    delay.offline = false;
    onlineManager.setOnline(true);
    action.mockReset();
    action.mockResolvedValue({ success: true });
  });

  it('vient de la base, pas du navigateur', async () => {
    rows.current = [
      { id: 'a', plan_x: 220, plan_y: 60 },
      { id: 'b', plan_x: null, plan_y: null },
    ];
    window.localStorage.setItem(KEY, JSON.stringify({ b: { x: 1, y: 1 } }));
    const { result } = mount();
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 220, y: 60 } }));
  });

  it('reprend l ancienne disposition de l appareil au premier geste, puis l oublie', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { x: 10.4, y: 20 }, casse: null }));
    const { result } = mount();
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 10, y: 20 } }));

    await act(async () => result.current.setPosition('b', { x: 40, y: 60 }));
    expect(action).toHaveBeenCalledWith('t1', 'z1', [
      { tableId: 'b', position: { x: 40, y: 60 } },
      { tableId: 'a', position: { x: 10, y: 20 } },
    ]);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    await waitFor(() =>
      expect(result.current.positions).toEqual({ a: { x: 10, y: 20 }, b: { x: 40, y: 60 } }),
    );
  });

  it('un geste suivant n envoie que la table deplacee', async () => {
    rows.current = [{ id: 'a', plan_x: 220, plan_y: 60 }];
    const { result } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    await act(async () => result.current.setPosition('b', { x: 40, y: 60 }));
    expect(action).toHaveBeenCalledWith('t1', 'z1', [{ tableId: 'b', position: { x: 40, y: 60 } }]);
  });

  it('echec : previent et remet la table a sa place', async () => {
    rows.current = [{ id: 'a', plan_x: 220, plan_y: 60 }];
    let refuse = (): void => undefined;
    action.mockReturnValue(
      new Promise((resolve) => {
        refuse = () => resolve({ error: 'non' });
      }),
    );
    const onError = vi.fn();
    const { result } = mount(onError);
    await waitFor(() => expect(result.current.isPending).toBe(false));
    act(() => result.current.setPosition('a', { x: 0, y: 0 }));
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 0, y: 0 } }));
    refuse();
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 220, y: 60 } }));
    expect(onError).toHaveBeenCalledOnce();
  });

  it('remise a zero : chaque table placee redevient automatique', async () => {
    rows.current = [{ id: 'a', plan_x: 220, plan_y: 60 }];
    const { result } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    await act(async () => result.current.reset());
    expect(action).toHaveBeenCalledWith('t1', 'z1', [{ tableId: 'a', position: null }]);
    await waitFor(() => expect(result.current.positions).toEqual({}));
  });

  it('geste pendant une relecture : la nouvelle place reste, sans erreur', async () => {
    rows.current = [{ id: 'a', plan_x: 20, plan_y: 20 }];
    serve(true);
    const { result, client } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    delay.ms = 60;
    act(() => void client.refetchQueries({ queryKey: ['plan-positions'] }));
    await wait(10);
    act(() => result.current.setPosition('a', { x: 200, y: 200 }));
    await wait(120);
    expect(result.current.positions).toEqual({ a: { x: 200, y: 200 } });
    expect(result.current.isError).toBe(false);
  });

  it('un geste refuse n efface pas le geste suivant reussi', async () => {
    rows.current = [
      { id: 'a', plan_x: 20, plan_y: 20 },
      { id: 'b', plan_x: 40, plan_y: 40 },
    ];
    serve(false, true);
    const { result } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    act(() => result.current.setPosition('a', { x: 200, y: 200 }));
    act(() => result.current.setPosition('b', { x: 400, y: 400 }));
    await wait(120);
    expect(result.current.positions).toEqual({ a: { x: 20, y: 20 }, b: { x: 400, y: 400 } });
  });

  it('deux gestes refuses sur la meme table, hors ligne : retour a la place de la base', async () => {
    rows.current = [{ id: 'a', plan_x: 20, plan_y: 20 }];
    serve(false, false);
    const { result } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    delay.offline = true;
    act(() => result.current.setPosition('a', { x: 200, y: 200 }));
    act(() => result.current.setPosition('a', { x: 400, y: 400 }));
    await wait(120);
    expect(result.current.positions).toEqual({ a: { x: 20, y: 20 } });
  });

  it('premier geste refuse : l ancienne disposition part avec le suivant', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { x: 1, y: 1 }, c: { x: 9000, y: -3 } }));
    serve(false, true);
    const { result } = mount();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    act(() => result.current.setPosition('b', { x: 200, y: 200 }));
    act(() => result.current.setPosition('d', { x: 400, y: 400 }));
    await wait(120);
    // Bornee au plan : une valeur hors limites ferait refuser toute la reprise.
    const kept = { a: { x: 1, y: 1 }, c: { x: 4000, y: 0 }, d: { x: 400, y: 400 } };
    expect(result.current.positions).toEqual(kept);
    expect(rows.current.map((r) => r.id).sort()).toEqual(['a', 'c', 'd']);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('remise a zero faite ailleurs : l ancienne disposition de cet appareil ne revient pas', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { x: 700, y: 7 } }));
    rows.current = [{ id: 'a', plan_x: 20, plan_y: 20 }];
    const { result, client } = mount();
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 20, y: 20 } }));
    rows.current = [{ id: 'a', plan_x: null, plan_y: null }];
    await act(() => client.refetchQueries());
    await waitFor(() => expect(result.current.positions).toEqual({}));
  });

  it('remise a zero d une disposition jamais envoyee : elle disparait aussi de l ecran', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { x: 700, y: 7 } }));
    serve(true);
    const { result } = mount();
    await waitFor(() => expect(result.current.positions).toEqual({ a: { x: 700, y: 7 } }));
    act(() => result.current.reset());
    await wait(60);
    expect(result.current.positions).toEqual({});
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('hors ligne sans lecture prealable : pas de chargement sans fin', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ a: { x: 700, y: 7 } }));
    delay.offline = true;
    onlineManager.setOnline(false);
    const { result } = mount(vi.fn(), 3);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isPending).toBe(true);
    expect(result.current.positions).toEqual({ a: { x: 700, y: 7 } });
  });

  it('remet a zero plus de 200 tables en plusieurs envois', async () => {
    rows.current = Array.from({ length: 450 }, (_, i) => ({ id: `t${i}`, plan_x: i, plan_y: 1 }));
    serve();
    const { result } = mount();
    await waitFor(() => expect(Object.keys(result.current.positions)).toHaveLength(450));

    act(() => result.current.reset());
    await waitFor(() => expect(action).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(rows.current.every((r) => r.plan_x === null)).toBe(true));
    expect(action.mock.calls.map((call) => call[2].length)).toEqual([200, 200, 50]);
  });

  it('un envoi refuse au milieu ne remet que les tables non enregistrees', async () => {
    rows.current = Array.from({ length: 250 }, (_, i) => ({ id: `t${i}`, plan_x: i, plan_y: 1 }));
    serve(true, false);
    const { result } = mount();
    await waitFor(() => expect(Object.keys(result.current.positions)).toHaveLength(250));

    act(() => result.current.reset());
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(Object.keys(result.current.positions)).toHaveLength(50));
  });
});
