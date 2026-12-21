import { beforeEach, describe, expect, it, vi } from 'vitest';

// Short securite (19/12/2026): /api/version etait public, en lecture, sans
// aucune limite par adresse. Le vrai limiteur en memoire est utilise ici.

vi.mock('@/lib/rate-limit', () => ({
  getClientIp: (r: Request) => r.headers.get('x-forwarded-for') ?? 'inconnue',
}));
vi.mock('@/lib/app-version', () => ({ APP_VERSION: 'abc123' }));

const requete = (ip = '203.0.113.7') =>
  new Request('https://attabl.com/api/version', { headers: { 'x-forwarded-for': ip } });

async function routeNeuve() {
  vi.resetModules();
  return import('../route');
}

describe('GET /api/version', () => {
  beforeEach(() => vi.resetModules());

  it('sous la limite: 200, la version servie, jamais mise en cache', async () => {
    const { GET } = await routeNeuve();
    const res = GET(requete());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 'abc123' });
    expect(res.headers.get('Cache-Control')).toContain('no-store');
  });

  it('au-dela de 600 par minute depuis une adresse: 429 sans la version; une autre adresse passe', async () => {
    const { GET } = await routeNeuve();
    for (let i = 0; i < 600; i++) expect(GET(requete()).status).toBe(200);
    const refus = GET(requete());
    expect(refus.status).toBe(429);
    expect(await refus.json()).not.toHaveProperty('version');
    expect(GET(requete('198.51.100.9')).status).toBe(200);
  });
});
