import { beforeEach, describe, expect, it, vi } from 'vitest';

// S10 (audit securite 2026-12-04): une rafale sur /api/health ne doit plus
// lancer une requete en base par appel.

const { requetesBase } = vi.hoisted(() => ({ requetesBase: { n: 0, erreur: null as unknown } }));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
const { limite } = vi.hoisted(() => ({ limite: { succes: true, appels: [] as string[] } }));
vi.mock('@/lib/rate-limit', () => ({
  sondePubliqueLimiter: {
    check: async (id: string) => {
      limite.appels.push(id);
      return { success: limite.succes };
    },
  },
  getClientIp: () => '203.0.113.7',
}));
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

const requete = () => new Request('https://attabl.com/api/health');

async function routeNeuve() {
  vi.resetModules();
  return import('../route');
}

describe('GET /api/health', () => {
  beforeEach(() => {
    requetesBase.n = 0;
    requetesBase.erreur = null;
    vi.useRealTimers();
    limite.succes = true;
    limite.appels = [];
  });

  it('une rafale de 50 appels ne lance qu une requete en base', async () => {
    const { GET } = await routeNeuve();
    const reponses = await Promise.all(Array.from({ length: 50 }, () => GET(requete())));
    expect(reponses.every((r) => r.status === 200)).toBe(true);
    expect(requetesBase.n).toBe(1);
  });

  it('temoin: apres 10 s, la base est sondee a nouveau (la sonde suit la panne)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { GET } = await routeNeuve();
    expect((await GET(requete())).status).toBe(200);
    requetesBase.erreur = { message: 'panne' };
    vi.setSystemTime(Date.now() + 10_001);
    expect((await GET(requete())).status).toBe(503);
    expect(requetesBase.n).toBe(2);
  });

  it('au-dela de la limite par adresse: 429, sans sonder la base', async () => {
    const { GET } = await routeNeuve();
    limite.succes = false;
    const res = await GET(requete());
    expect(res.status).toBe(429);
    expect(requetesBase.n).toBe(0);
    expect(limite.appels).toEqual(['203.0.113.7']);
  });

  it('temoin: sous la limite, la sonde repond 200', async () => {
    const { GET } = await routeNeuve();
    expect((await GET(requete())).status).toBe(200);
    expect(limite.appels).toEqual(['203.0.113.7']);
  });
});
