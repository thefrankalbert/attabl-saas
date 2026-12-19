import { beforeEach, describe, expect, it, vi } from 'vitest';

// S10 (audit securite 2026-12-04): une rafale sur /api/health ne doit plus
// lancer une requete en base par appel.

const { requetesBase } = vi.hoisted(() => ({ requetesBase: { n: 0, erreur: null as unknown } }));

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/rate-limit', () => ({
  getClientIp: (r: Request) => r.headers.get('x-forwarded-for') ?? 'inconnue',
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

const requete = (ip = '203.0.113.7') =>
  new Request('https://attabl.com/api/health', { headers: { 'x-forwarded-for': ip } });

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

  it('au-dela de 600 par minute depuis une adresse: 429, sans sonder la base', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { GET } = await routeNeuve();
    for (let i = 0; i < 600; i++) await GET(requete());
    const n = requetesBase.n;
    // Cache base expire (10 s), fenetre du limiteur (60 s) toujours ouverte:
    // si le limiteur passait apres la base, celle-ci serait sondee ici.
    vi.setSystemTime(Date.now() + 10_001);
    expect((await GET(requete())).status).toBe(429);
    expect(requetesBase.n).toBe(n);
  });

  it('temoin: la sonde Sentry, depuis une autre adresse, repond 200 pendant la rafale', async () => {
    const { GET } = await routeNeuve();
    for (let i = 0; i < 601; i++) await GET(requete());
    expect((await GET(requete('198.51.100.9'))).status).toBe(200);
  });
});
