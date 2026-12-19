import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { estEspaceRestaurant, nextExigePreuvePlateforme } from '../next-exige-plateforme';

type Reponse = { data: unknown; error: unknown };

/** Faux client: `admin_users` rend `reponse` et enregistre les filtres poses. */
function client(reponse: Reponse) {
  const filtres: Array<[string, unknown]> = [];
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'limit']) chain[m] = () => chain;
  for (const m of ['eq', 'is']) {
    chain[m] = (col: string, val: unknown) => {
      filtres.push([col, val]);
      return chain;
    };
  }
  chain.maybeSingle = async () => reponse;
  return { supabase: { from: () => chain } as unknown as SupabaseClient, filtres };
}

const MEMBRE: Reponse = { data: { id: 'au-1' }, error: null };
const NON_MEMBRE: Reponse = { data: null, error: null };

describe('nextExigePreuvePlateforme', () => {
  it.each([
    '/admin/platform',
    '/admin/platform/retours-beta',
    '/admin/tenants',
    '/admin/tenants?x=1',
  ])('console et Command Center (%s): exige, sans lire la base', async (next) => {
    const { supabase, filtres } = client(MEMBRE);
    expect(await nextExigePreuvePlateforme(supabase, 'u1', next)).toBe(true);
    expect(filtres).toHaveLength(0);
  });

  it('restaurant dont le compte est membre VIVANT: n exige pas (pas de code inutile)', async () => {
    const { supabase, filtres } = client(MEMBRE);
    expect(await nextExigePreuvePlateforme(supabase, 'u1', '/sites/resto/admin/orders')).toBe(
      false,
    );
    expect(filtres).toContainEqual(['tenants.slug', 'resto']);
    expect(filtres).toContainEqual(['is_active', true]);
    expect(filtres).toContainEqual(['deleted_at', null]);
  });

  it('restaurant dont le compte n est PAS membre (proprietaire virtuel): exige', async () => {
    const { supabase } = client(NON_MEMBRE);
    expect(await nextExigePreuvePlateforme(supabase, 'u1', '/sites/resto/admin')).toBe(true);
  });

  it('erreur de lecture de l appartenance: exige (la boite s ouvre, sans risque)', async () => {
    const { supabase } = client({ data: null, error: { message: 'x' } });
    expect(await nextExigePreuvePlateforme(supabase, 'u1', '/sites/resto/admin')).toBe(true);
  });

  it.each(['/', '/sites/resto/menu', '/administration', '/sites/resto/administration'])(
    'destination hors perimetre plateforme (%s): n exige pas',
    async (next) => {
      const { supabase } = client(NON_MEMBRE);
      expect(await nextExigePreuvePlateforme(supabase, 'u1', next)).toBe(false);
    },
  );
});

describe('estEspaceRestaurant (fenetre de 15 min du proprietaire virtuel, L2-M1)', () => {
  it.each(['/sites/resto/admin', '/sites/resto/admin/orders', '/sites/resto/admin?x=1'])(
    'espace d un restaurant (%s): vrai',
    (next) => expect(estEspaceRestaurant(next)).toBe(true),
  );
  it.each([
    '/admin/platform',
    '/admin/tenants',
    '/sites/resto/menu',
    '/sites/resto/administration',
  ])('hors espace d un restaurant (%s): faux', (next) =>
    expect(estEspaceRestaurant(next)).toBe(false),
  );
});
