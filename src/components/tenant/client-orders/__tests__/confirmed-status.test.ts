import { describe, it, expect, vi } from 'vitest';
import {
  createStatusConfirmer,
  fetchConfirmedStatus,
  readStatusBroadcast,
} from '../confirmed-status';

// Audit securite du 2026-12-13 (L1-B7): le canal order:<id> est public, un
// evenement recu n'est qu'un signal. Le statut montre est relu dans la base.

describe('readStatusBroadcast', () => {
  it('accepte un statut connu pour la commande suivie', () => {
    expect(readStatusBroadcast({ id: 'o1', status: 'ready' }, 'o1')).toBe('o1');
  });

  it.each([
    ['un statut inconnu', { id: 'o1', status: 'pirate' }],
    ['un statut qui n est pas une chaine', { id: 'o1', status: 42 }],
    ['une autre commande', { id: 'o2', status: 'ready' }],
    ['un evenement sans identifiant', { status: 'ready' }],
    ['une charge vide', null],
  ])('ignore %s', (_cas, payload) => {
    expect(readStatusBroadcast(payload, 'o1')).toBeNull();
  });
});

describe('fetchConfirmedStatus', () => {
  const client = (data: unknown, error: unknown = null) => ({
    rpc: vi.fn().mockResolvedValue({ data, error }),
  });

  it('rend le statut lu en base pour cette commande', async () => {
    const supabase = client([{ id: 'o1', status: 'preparing' }]);
    await expect(fetchConfirmedStatus(supabase as never, 't1', 'o1')).resolves.toBe('preparing');
    expect(supabase.rpc).toHaveBeenCalledWith('get_orders_for_tracking', {
      p_tenant_id: 't1',
      p_order_ids: ['o1'],
    });
  });

  it('rend null sur erreur, ligne absente ou statut inconnu', async () => {
    await expect(
      fetchConfirmedStatus(client(null, { message: 'x' }) as never, 't1', 'o1'),
    ).resolves.toBeNull();
    await expect(fetchConfirmedStatus(client([]) as never, 't1', 'o1')).resolves.toBeNull();
    await expect(
      fetchConfirmedStatus(client([{ id: 'o1', status: 'pirate' }]) as never, 't1', 'o1'),
    ).resolves.toBeNull();
  });
});

describe('createStatusConfirmer', () => {
  it('une rafale donne une lecture en cours plus une seule de rattrapage', async () => {
    let resolve: (s: string) => void = () => {};
    const fetchStatus = vi.fn(
      () =>
        new Promise<string | null>((r) => {
          resolve = r;
        }),
    );
    const onConfirmed = vi.fn();
    const c = createStatusConfirmer(fetchStatus, onConfirmed);

    c.request('o1');
    c.request('o1');
    c.request('o1');
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    resolve('preparing');
    await vi.waitFor(() => expect(fetchStatus).toHaveBeenCalledTimes(2));
    resolve('ready');
    await vi.waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(2));
    expect(onConfirmed).toHaveBeenLastCalledWith('o1', 'ready');
  });

  it('ne rend plus rien apres cancel', async () => {
    let resolve: (s: string) => void = () => {};
    const onConfirmed = vi.fn();
    const c = createStatusConfirmer(
      () =>
        new Promise<string | null>((r) => {
          resolve = r;
        }),
      onConfirmed,
    );
    c.request('o1');
    c.cancel();
    resolve('ready');
    await Promise.resolve();
    await Promise.resolve();
    expect(onConfirmed).not.toHaveBeenCalled();
  });
});
