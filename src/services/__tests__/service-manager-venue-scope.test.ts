import { describe, it, expect, vi } from 'vitest';
import { createServiceManagerService } from '../service-manager.service';
import { createFakeSupabase } from './helpers/fake-supabase';

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

// order.service est protege: seule la lecture des commandes pretes est simulee.
const ready = vi.hoisted(() => ({ orders: [] as Record<string, unknown>[] }));
vi.mock('../order.service', () => ({
  createOrderService: () => ({ listReadyOrdersToday: async () => ready.orders }),
}));

// TZ-01: le Service ne montre que les zones, les tables et les commandes pretes
// de l'espace choisi. Jeu de donnees: la zone d'un AUTRE espace du meme
// restaurant et celle d'un autre restaurant sont placees AVANT la bonne, pour
// que retirer un filtre fasse echouer le test.
function world() {
  return createFakeSupabase({
    venues: [
      { id: 'v-other-tenant', tenant_id: 'tenant-B' },
      { id: 'v-other', tenant_id: 'tenant-A' },
      { id: 'v-here', tenant_id: 'tenant-A' },
    ],
    zones: [
      { id: 'z-b', venue_id: 'v-other-tenant', display_order: 0 },
      { id: 'z-other', venue_id: 'v-other', display_order: 0 },
      { id: 'z-here', venue_id: 'v-here', display_order: 1 },
    ],
    tables: [
      { id: 't-other', tenant_id: 'tenant-A', zone_id: 'z-other', table_number: 'B1' },
      { id: 't-here', tenant_id: 'tenant-A', zone_id: 'z-here', table_number: 'A1' },
    ],
    admin_users: [],
    poste_permissions: [],
    table_sessions: [],
  });
}

describe('loadDashboard: un seul espace (TZ-01)', () => {
  it('ne rend que les zones de l espace choisi', async () => {
    ready.orders = [];
    const { client } = world();
    const { zones } = await createServiceManagerService(client).loadDashboard('tenant-A', 'v-here');
    expect(zones.map((z) => z.id)).toEqual(['z-here']);
  });

  it('temoin: l autre espace du meme restaurant se lit quand on le choisit', async () => {
    ready.orders = [];
    const { client } = world();
    const { zones } = await createServiceManagerService(client).loadDashboard(
      'tenant-A',
      'v-other',
    );
    expect(zones.map((z) => z.id)).toEqual(['z-other']);
  });

  it('un espace d un autre restaurant ne rend rien', async () => {
    ready.orders = [];
    const { client } = world();
    const { zones } = await createServiceManagerService(client).loadDashboard(
      'tenant-A',
      'v-other-tenant',
    );
    expect(zones).toEqual([]);
  });

  it('les commandes pretes d une table d un autre espace sont ecartees', async () => {
    ready.orders = [
      { id: 'o-other', table_number: 'B1' },
      { id: 'o-here', table_number: 'A1' },
    ];
    const { client } = world();
    const { readyOrders } = await createServiceManagerService(client).loadDashboard(
      'tenant-A',
      'v-here',
    );
    expect(readyOrders.map((o) => (o as { id: string }).id)).toEqual(['o-here']);
  });
});
