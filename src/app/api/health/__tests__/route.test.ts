import { beforeEach, describe, expect, it, vi } from 'vitest';

// S10 (audit securite 2026-12-04): une rafale sur /api/health ne doit plus
// lancer une requete en base par appel.

const { requetesBase } = vi.hoisted(() => ({ requetesBase: { n: 0, erreur: null as unknown } }));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        limit: () => ({
          abortSignal: async () => {
            requetesBase.n++;
            return { error: requetesBase.erreur };
          },
        }),
      }),
    }),
  }),
}));

async function routeNeuve() {
  vi.resetModules();
  return import('../route');
}

describe('GET /api/health', () => {
  beforeEach(() => {
    requetesBase.n = 0;
    requetesBase.erreur = null;
    vi.useRealTimers();
  });

  it('une rafale de 50 appels ne lance qu une requete en base', async () => {
    const { GET } = await routeNeuve();
    const reponses = await Promise.all(Array.from({ length: 50 }, () => GET()));
    expect(reponses.every((r) => r.status === 200)).toBe(true);
    expect(requetesBase.n).toBe(1);
  });

  it('temoin: apres 10 s, la base est sondee a nouveau (la sonde suit la panne)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { GET } = await routeNeuve();
    expect((await GET()).status).toBe(200);
    requetesBase.erreur = { message: 'panne' };
    vi.setSystemTime(Date.now() + 10_001);
    expect((await GET()).status).toBe(503);
    expect(requetesBase.n).toBe(2);
  });
});
