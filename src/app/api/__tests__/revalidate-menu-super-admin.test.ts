import { describe, it, expect, vi, beforeEach } from 'vitest';

// Audit d'equipe du 2026-11-27: un super administrateur non membre du
// restaurant ne vide le cache de sa carte qu'avec une session de plateforme
// conforme. N3 du test d'intrusion: la garde est `isSuperAdmin`, qui filtre
// aussi `deleted_at` (la lecture maison ne le faisait pas).

vi.mock('server-only', () => ({}));

const { mockGetClaims, mockRpc, mockFrom, mockRevalidateTag, etat } = vi.hoisted(() => ({
  mockGetClaims: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRevalidateTag: vi.fn(),
  etat: {
    /** Lignes `admin_users` vues par la garde de super administrateur. */
    lignesSuper: [] as Array<{ is_super_admin: boolean }>,
    filtres: [] as Array<{ col: string; val: unknown }>,
  },
}));

vi.mock('next/cache', () => ({ revalidateTag: mockRevalidateTag, revalidatePath: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  revalidateMenuLimiter: { check: vi.fn(() => Promise.resolve({ success: true })) },
  getClientIp: vi.fn(() => '127.0.0.1'),
}));
vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn(() => null) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/auth/get-session', () => ({
  getAuthenticatedUser: vi.fn(async () => ({
    user: { id: 'super-1' },
    supabase: { auth: { getClaims: mockGetClaims }, rpc: mockRpc, from: mockFrom },
  })),
  AuthError: class AuthError extends Error {},
}));

import { POST } from '@/app/api/revalidate-menu/route';
import { claimsAal2 } from '@/lib/auth/__tests__/plateforme-fixtures';

/** Chaine qui rend `data` a maybeSingle() et `lignes` a `.is('deleted_at', null)` (isSuperAdmin). */
function chain(data: unknown, table: string) {
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'limit']) {
    c[m] = vi.fn((col?: string, val?: unknown) => {
      if (m === 'eq') etat.filtres.push({ col: `${table}.${col}`, val });
      return c;
    });
  }
  c.is = vi.fn((col: string, val: unknown) => {
    etat.filtres.push({ col: `${table}.${col}`, val });
    // isSuperAdmin termine par `.is(...)` ; la garde de membre par `.maybeSingle()`.
    return Object.assign(Promise.resolve({ data: etat.lignesSuper, error: null }), c);
  });
  c.maybeSingle = vi.fn(() => Promise.resolve({ data, error: null }));
  return c;
}

function req(): Request {
  return new Request('http://localhost/api/revalidate-menu', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'client-b' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  etat.filtres = [];
  etat.lignesSuper = [{ is_super_admin: true }];
  mockRpc.mockResolvedValue({ data: true, error: null });
  mockGetClaims.mockResolvedValue({ data: { claims: claimsAal2() }, error: null });
  // Restaurant client-b; l'appelant n'y a AUCUNE ligne de membre.
  mockFrom.mockImplementation((t: string) => chain(t === 'tenants' ? { id: 'tenant-b' } : null, t));
});

describe('POST /api/revalidate-menu - super administrateur non membre', () => {
  it('refuse en session aal1 (mot de passe seul)', async () => {
    mockGetClaims.mockResolvedValue({ data: { claims: { aal: 'aal1' } }, error: null });
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });

  it('refuse une preuve de plus de 12 h (reverification requise)', async () => {
    mockGetClaims.mockResolvedValue({
      data: { claims: claimsAal2(12 * 3600 + 60) },
      error: null,
    });
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
  });

  it('accepte en session de plateforme conforme (temoin positif)', async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(mockRevalidateTag).toHaveBeenCalled();
  });

  it('N3: une ligne super administrateur SUPPRIMEE (deleted_at) est refusee', async () => {
    // isSuperAdmin ne voit que les lignes vivantes: la base ne rend rien.
    etat.lignesSuper = [];
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(mockRevalidateTag).not.toHaveBeenCalled();
    // Temoin: le filtre deleted_at est bien pose sur la lecture de super administrateur.
    expect(etat.filtres).toContainEqual({ col: 'admin_users.deleted_at', val: null });
  });
});
