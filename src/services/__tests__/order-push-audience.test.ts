import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { loadOrderPushAudience } from '../order-push-audience';

type Membre = { id: string; postes: unknown; permission_overrides: unknown };

let equipe: { data: Membre[] | null; error: unknown };
let reglages: { data: unknown[] | null; error: unknown };
let filtres: [string, unknown][];

function fausseBase(): SupabaseClient {
  return {
    from: (table: string) => {
      const reponse = table === 'admin_users' ? equipe : reglages;
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.eq = (col: string, v: unknown) => (filtres.push([`${table}.${col}`, v]), c);
      c.is = (col: string, v: unknown) => (filtres.push([`${table}.${col}`, v]), c);
      c.in = (col: string, v: unknown) => (filtres.push([`${table}.${col}`, v]), c);
      c.then = (ok: (v: unknown) => unknown) => Promise.resolve(reponse).then(ok);
      return c;
    },
  } as unknown as SupabaseClient;
}

const membre = (id: string, postes: string[], permission_overrides: unknown = null): Membre => ({
  id,
  postes,
  permission_overrides,
});

describe('loadOrderPushAudience', () => {
  beforeEach(() => {
    filtres = [];
    reglages = { data: [], error: null };
    equipe = { data: [], error: null };
  });

  it('groupe par page: cuisine vers /kitchen, salle et caisse vers /orders', async () => {
    equipe = {
      data: [
        membre('cuisinier', ['cook']),
        membre('serveur', ['waiter']),
        membre('caissier', ['cashier']),
        membre('patron', ['owner']),
      ],
      error: null,
    };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect([...audience.keys()].sort()).toEqual(['/kitchen', '/orders']);
    expect(audience.get('/kitchen')).toEqual(['cuisinier']);
    expect((audience.get('/orders') ?? []).sort()).toEqual(['caissier', 'patron', 'serveur']);
  });

  it('un membre sans droit sur les commandes n est dans aucun groupe', async () => {
    equipe = { data: [membre('vide', []), membre('cuisinier', ['cook'])], error: null };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect([...audience.values()].flat()).toEqual(['cuisinier']);
  });

  it('un reglage par personne ouvre ou retire le droit', async () => {
    equipe = {
      data: [
        membre('promu', [], { 'orders.take': true }),
        membre('retire', ['cook'], { 'kitchen.track': false }),
      ],
      error: null,
    };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect(audience.get('/orders')).toEqual(['promu']);
    expect([...audience.values()].flat()).not.toContain('retire');
  });

  it('un reglage du restaurant retire le droit a tout un poste', async () => {
    reglages = {
      data: [{ poste: 'cook', permissions: { 'kitchen.track': false } }],
      error: null,
    };
    equipe = {
      data: [membre('cuisinier', ['cook']), membre('caissier', ['cashier'])],
      error: null,
    };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect([...audience.values()].flat()).toEqual(['caissier']);
  });

  it('filtre le restaurant, les membres actifs et non supprimes dans la requete', async () => {
    await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect(filtres).toContainEqual(['admin_users.tenant_id', 'tenant-a']);
    expect(filtres).toContainEqual(['admin_users.is_active', true]);
    expect(filtres).toContainEqual(['admin_users.deleted_at', null]);
  });

  it('echec ferme: reglages illisibles, un cuisinier par defaut n est PAS destinataire, le proprietaire oui', async () => {
    reglages = { data: null, error: { message: 'panne' } };
    equipe = {
      data: [
        membre('cuisinier', ['cook']),
        membre('patron', ['owner']),
        membre('promu', ['cook'], { 'kitchen.track': true }),
      ],
      error: null,
    };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');
    const tous = [...audience.values()].flat();

    expect(tous).not.toContain('cuisinier');
    expect(tous).toContain('patron');
    // Un reglage par personne explicite reste honore.
    expect(tous).toContain('promu');
  });

  it('temoin: les memes membres, reglages lisibles, le cuisinier EST destinataire', async () => {
    equipe = { data: [membre('cuisinier', ['cook'])], error: null };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect(audience.get('/kitchen')).toEqual(['cuisinier']);
  });

  it('equipe illisible: table vide, personne n est prevenu', async () => {
    equipe = { data: null, error: { message: 'panne' } };
    const audience = await loadOrderPushAudience(fausseBase(), 'tenant-a');

    expect(audience.size).toBe(0);
  });
});
