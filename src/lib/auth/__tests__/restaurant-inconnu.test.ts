import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  answer: { data: [], error: null } as { data: { tenant_id: string }[] | null; error: unknown },
  from: vi.fn(),
}));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUser: async () => {
    if (!h.user) throw new Error('Non authentifie');
    const query = {
      select: () => query,
      eq: () => query,
      is: () => query,
      limit: async () => h.answer,
    };
    h.from.mockReturnValue(query);
    return { user: h.user, supabase: { from: h.from } };
  },
}));
import { refuseUnknownRestaurant } from '../restaurant-inconnu';

const members = (...ids: string[]) => ({
  data: ids.map((tenant_id) => ({ tenant_id })),
  error: null,
});

describe('refuseUnknownRestaurant', () => {
  beforeEach(() => {
    h.user = { id: 'u1' };
    h.from.mockClear();
  });

  it('plusieurs restaurants et aucun indice : refuse au lieu de prendre le plus ancien', async () => {
    h.answer = members('a', 'b');
    const res = await refuseUnknownRestaurant(new Headers());
    expect(res?.status).toBe(409);
    expect((await res?.json()).code).toBe('restaurant_inconnu');
  });

  it('un seul restaurant : passe', async () => {
    h.answer = members('a');
    expect(await refuseUnknownRestaurant(new Headers())).toBeNull();
  });

  it('restaurant dans la requete : passe sans lire la base, la garde suivante le verifie', async () => {
    h.answer = members('a', 'b');
    expect(await refuseUnknownRestaurant(new Headers({ 'x-tenant-slug-hint': 'b' }))).toBeNull();
    expect(h.from).not.toHaveBeenCalled();
  });

  it('base illisible : 503, l entree reste en file', async () => {
    h.answer = { data: null, error: { code: '08006' } };
    expect((await refuseUnknownRestaurant(new Headers()))?.status).toBe(503);
  });

  it('sans session : l erreur d authentification remonte a la route', async () => {
    h.user = null;
    await expect(refuseUnknownRestaurant(new Headers())).rejects.toThrow('Non authentifie');
  });
});
