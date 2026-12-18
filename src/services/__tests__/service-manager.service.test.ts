import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceManagerService } from '../service-manager.service';
import { ServiceError } from '../errors';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// order.service est un fichier protege: on simule seulement la lecture des
// commandes pretes, le reste du service n'est pas concerne ici.
const ready = vi.hoisted(() => ({ orders: [] as Record<string, unknown>[] }));
vi.mock('../order.service', () => ({
  createOrderService: () => ({ listReadyOrdersToday: async () => ready.orders }),
}));

type Result = { data: unknown; error: { message: string } | null };

interface World {
  members: Record<string, unknown>[];
  posteRead: Result;
  otherVenueTables: Result;
}
let world: World;

function member(id: string, postes: string[], overrides: Record<string, boolean> | null = null) {
  return {
    id,
    tenant_id: 'tenant-A',
    user_id: `auth-${id}`,
    full_name: `Nom ${id}`,
    postes,
    permission_overrides: overrides,
    is_active: true,
  };
}

function client(): SupabaseClient {
  return {
    from: (table: string) => {
      const result: Result =
        table === 'admin_users'
          ? { data: world.members, error: null }
          : table === 'poste_permissions'
            ? world.posteRead
            : table === 'tables'
              ? world.otherVenueTables
              : { data: [], error: null };
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'neq', 'is', 'order']) chain[m] = () => chain;
      chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return chain;
    },
  } as unknown as SupabaseClient;
}

const ids = async () =>
  (await createServiceManagerService(client()).loadDashboard('tenant-A', 'venue-1')).servers.map(
    (s) => s.id,
  );

beforeEach(() => {
  ready.orders = [];
  world = {
    members: [],
    posteRead: { data: [], error: null },
    otherVenueTables: { data: [], error: null },
  };
});

describe('loadDashboard: serveurs proposes = droit EFFECTIF orders.take entier', () => {
  it('un serveur est propose, un chef ne l est pas', async () => {
    world.members = [member('w', ['waiter']), member('c', ['chef'])];
    expect(await ids()).toEqual(['w']);
  });

  it('un serveur dont orders.take est retire par personne n est pas propose (temoin: sans reglage il l est)', async () => {
    world.members = [member('w1', ['waiter']), member('w2', ['waiter'], { 'orders.take': false })];
    expect(await ids()).toEqual(['w1']);
  });

  it('le restaurant retire orders.take au poste serveur: refuse, mais un serveur+caissier reste propose (cumul)', async () => {
    world.members = [member('w', ['waiter']), member('wc', ['waiter', 'cashier'])];
    world.posteRead = {
      data: [{ poste: 'waiter', permissions: { 'orders.take': false } }],
      error: null,
    };
    expect(await ids()).toEqual(['wc']);
  });

  it('un reglage personnel a true rend propose un membre dont le poste n a pas le droit', async () => {
    world.members = [member('c', ['chef'], { 'orders.take': true })];
    expect(await ids()).toEqual(['c']);
  });

  it('echec de lecture de poste_permissions: ServiceError (echec ferme)', async () => {
    world.members = [member('w', ['waiter'])];
    world.posteRead = { data: null, error: { message: 'timeout' } };
    await expect(
      createServiceManagerService(client()).loadDashboard('tenant-A', 'venue-1'),
    ).rejects.toBeInstanceOf(ServiceError);
  });

  it('permission_overrides ne quitte pas le service', async () => {
    world.members = [member('w', ['waiter'], { 'orders.take': true })];
    const { servers } = await createServiceManagerService(client()).loadDashboard(
      'tenant-A',
      'venue-1',
    );
    expect(servers).toHaveLength(1);
    expect(servers[0]).not.toHaveProperty('permission_overrides');
    expect(servers[0]).toMatchObject({ id: 'w', postes: ['waiter'] });
  });
});

describe('loadDashboard: commandes pretes de l espace affiche (TZ-01)', () => {
  const orders = [
    { id: 'o-here', table_number: 'A1' },
    { id: 'o-other', table_number: 'B1' },
    { id: 'o-takeaway', table_number: null },
    { id: 'o-unknown', table_number: 'ZZ' },
  ];
  const ids = async () =>
    (
      await createServiceManagerService(client()).loadDashboard('tenant-A', 'venue-1')
    ).readyOrders.map((o) => (o as { id: string }).id);

  it('drops orders on a table of another venue, keeps takeaway and unknown tables', async () => {
    ready.orders = orders;
    world.otherVenueTables = { data: [{ table_number: 'B1' }], error: null };
    expect(await ids()).toEqual(['o-here', 'o-takeaway', 'o-unknown']);
  });

  it('witness: with no other-venue table nothing is dropped', async () => {
    ready.orders = orders;
    expect(await ids()).toEqual(['o-here', 'o-other', 'o-takeaway', 'o-unknown']);
  });

  it('fails closed when the tables lookup fails', async () => {
    ready.orders = orders;
    world.otherVenueTables = { data: null, error: { message: 'down' } };
    await expect(ids()).rejects.toBeInstanceOf(ServiceError);
  });
});
