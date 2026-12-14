import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('verifyTurnstileToken', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns true when TURNSTILE_SECRET_KEY is not set (dev mode, NODE_ENV test)', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('any-token')).toBe(true);
  });

  it('returns true when Cloudflare responds success: true', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      }),
    );
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('valid-token')).toBe(true);
  });

  it('returns false when Cloudflare responds success: false', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: false }),
      }),
    );
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('bad-token')).toBe(false);
  });

  it('returns false when Cloudflare API returns non-ok status', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ success: false }),
      }),
    );
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('token')).toBe(false);
  });

  it('returns false when fetch throws (network error)', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('token')).toBe(false);
  });

  it('passes IP to Cloudflare when provided', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key');
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal('fetch', mockFetch);
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    await verifyTurnstileToken('token', '1.2.3.4');
    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('remoteip')).toBe('1.2.3.4');
  });

  const ok = () =>
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, hostname: 'evil.example.com' }),
    });

  it('production: cle manquante REFUSE (fail-closed)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site');
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(false);
  });

  it('production: cle publique manquante REFUSE aussi', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '');
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(false);
  });

  it('production Vercel: hostname etranger refuse, hostname attabl accepte', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site');
    vi.stubGlobal('fetch', ok());
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(false);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: 'radisson.attabl.com' }),
      }),
    );
    expect(await verifyTurnstileToken('tok')).toBe(true);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: 'notattabl.com' }),
      }),
    );
    expect(await verifyTurnstileToken('tok')).toBe(false);
  });

  it('hors production Vercel (preview): hostname non controle', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site');
    vi.stubGlobal('fetch', ok());
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(true);
  });

  it('B3 production: hostname absent REFUSE, NEXT_PUBLIC_APP_DOMAIN absent REFUSE', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }),
    );
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(false);

    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', '');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: 'attabl.com' }),
      }),
    );
    expect(await verifyTurnstileToken('tok')).toBe(false);
  });

  it('B3 temoin: production avec domaine configure et hostname valide ACCEPTE', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, hostname: 'attabl.com' }),
      }),
    );
    const { verifyTurnstileToken } = await import('@/lib/turnstile');
    expect(await verifyTurnstileToken('tok')).toBe(true);
  });
});
