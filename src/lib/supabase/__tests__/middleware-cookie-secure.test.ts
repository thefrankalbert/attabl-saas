/**
 * Audit L2-B1: le cookie de session rafraichi par le proxy (middleware.ts)
 * porte `Secure` en production, comme server.ts, et pas hors production
 * (http://localhost doit continuer a fonctionner).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@supabase/ssr', () => ({
  createServerClient: (
    _u: string,
    _k: string,
    opts: {
      cookies: {
        set: (n: string, v: string, o: Record<string, unknown>) => void;
        remove: (n: string, o: Record<string, unknown>) => void;
      };
    },
  ) => {
    opts.cookies.set('sb-abcd-auth-token', 'jeton', { path: '/', maxAge: 100 });
    opts.cookies.remove('sb-abcd-auth-token-code-verifier', { path: '/', maxAge: 0 });
    return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } };
  },
}));

async function cookiesPoses(): Promise<string[]> {
  const { createMiddlewareClient } = await import('../middleware');
  const { response } = await createMiddlewareClient(new NextRequest('https://attabl.com/admin'));
  return response.headers.getSetCookie();
}

describe('proxy: attribut Secure du cookie de session', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcd.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('NEXT_PUBLIC_APP_DOMAIN', 'attabl.com');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('production: pose et effacement portent Secure', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const poses = await cookiesPoses();
    expect(poses).toHaveLength(2);
    for (const c of poses) expect(c).toMatch(/;\s*Secure/i);
  });

  it('hors production: pas de Secure (temoin)', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const poses = await cookiesPoses();
    expect(poses).toHaveLength(2);
    for (const c of poses) expect(c).not.toMatch(/;\s*Secure/i);
  });
});
