import { beforeEach, describe, expect, it, vi } from 'vitest';

// Short securite (19/12/2026): /api/version etait public, en lecture, sans
// aucune limite par adresse.

const check = vi.fn();
vi.mock('@/lib/rate-limit', () => ({
  sondePubliqueLimiter: { check: (id: string) => check(id) },
  getClientIp: () => '203.0.113.7',
}));
vi.mock('@/lib/app-version', () => ({ APP_VERSION: 'abc123' }));

import { GET } from '../route';

const requete = () => new Request('https://attabl.com/api/version');

describe('GET /api/version', () => {
  beforeEach(() => {
    check.mockReset();
    check.mockResolvedValue({ success: true });
  });

  it('sous la limite: 200, la version servie, jamais mise en cache', async () => {
    const res = await GET(requete());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 'abc123' });
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(check).toHaveBeenCalledWith('203.0.113.7');
  });

  it('au-dela de la limite: 429, sans la version', async () => {
    check.mockResolvedValue({ success: false });
    const res = await GET(requete());
    expect(res.status).toBe(429);
    expect(await res.json()).not.toHaveProperty('version');
  });
});
