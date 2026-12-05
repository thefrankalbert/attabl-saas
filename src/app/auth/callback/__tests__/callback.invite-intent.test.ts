import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  exchange: vi.fn(),
  rows: { data: [] as unknown[], error: null as unknown },
  completeOAuthSignup: vi.fn(),
  traiter: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { exchangeCodeForSession: h.exchange },
    rpc: vi.fn(async () => ({ error: null })),
    from: (table: string) =>
      table === 'admin_users'
        ? { select: () => ({ eq: async () => h.rows }) }
        : { insert: async () => ({ error: null }) },
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock('@/services/signup.service', () => ({
  createSignupService: () => ({ completeOAuthSignup: h.completeOAuthSignup }),
}));
vi.mock('@/lib/auth/alerte-nouvelle-connexion', () => ({ traiterConnexionReussie: h.traiter }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { GET } from '../route';
import { INVITE_INTENT_COOKIE, signInviteIntent } from '@/lib/auth/invite-intent';

function callback(cookie?: string): Request {
  return new Request('https://attabl.com/auth/callback?code=abc', {
    headers: cookie ? { cookie: `${INVITE_INTENT_COOKIE}=${cookie}` } : {},
  });
}

const sessionUser = (factors: unknown[] = []) => ({
  data: {
    session: {
      user: { id: 'u-1', email: 'awa@gmail.com', created_at: 'x', factors, app_metadata: {} },
    },
  },
  error: null,
});

const ownerRow = {
  id: 'au-1',
  tenant_id: 't-1',
  is_super_admin: false,
  role: 'owner',
  postes: ['owner'],
  is_active: true,
  deleted_at: null,
  tenants: { slug: 'jardin', onboarding_completed: true, created_at: 'x', deleted_at: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'cle-de-test');
  h.exchange.mockResolvedValue(sessionUser());
  h.rows = { data: [], error: null };
  h.completeOAuthSignup.mockResolvedValue(undefined);
  h.traiter.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe('callback OAuth et cookie d invitation par lien (conception A.3, H3)', () => {
  it('cookie valide + compte SANS ligne : ecran de confirmation, aucun restaurant cree', async () => {
    const res = await GET(callback(signInviteIntent('inv-1', 'h')));
    expect(res.headers.get('location')).toBe('https://attabl.com/auth/accept-invite?suite=google');
    expect(h.completeOAuthSignup).not.toHaveBeenCalled();
    // Le cookie reste: l'ecran de confirmation en a besoin.
    expect(res.headers.get('set-cookie') ?? '').not.toMatch(/Max-Age=0/);
  });

  it('cookie valide + compte AVEC lignes : chemin normal, double authentification comprise, cookie efface', async () => {
    h.rows = { data: [ownerRow], error: null };
    h.exchange.mockResolvedValue(sessionUser([{ status: 'verified', factor_type: 'totp' }]));
    const res = await GET(callback(signInviteIntent('inv-1', 'h')));
    const location = res.headers.get('location') ?? '';
    expect(location).toMatch(/^https:\/\/attabl\.com\/auth\/mfa\?next=/);
    expect(location).not.toContain('accept-invite');
    expect(h.completeOAuthSignup).not.toHaveBeenCalled();
    expect(res.headers.get('set-cookie')).toMatch(
      new RegExp(`${INVITE_INTENT_COOKIE}=;.*Max-Age=0`),
    );
  });

  it('temoin : sans cookie, un compte neuf part a l inscription (restaurant cree)', async () => {
    const res = await GET(callback());
    expect(res.headers.get('location')).toBe('https://attabl.com/onboarding');
    expect(h.completeOAuthSignup).toHaveBeenCalled();
  });

  it('cookie falsifie ou expire : ignore, inscription normale, cookie efface', async () => {
    const vrai = signInviteIntent('inv-1', 'h');
    const falsifie = `${vrai.split('.')[0]}.AAAA`;
    const expire = signInviteIntent('inv-1', 'h', Date.now() - 16 * 60 * 1000);
    for (const cookie of [falsifie, expire]) {
      h.completeOAuthSignup.mockClear();
      const res = await GET(callback(cookie));
      expect(res.headers.get('location')).toBe('https://attabl.com/onboarding');
      expect(h.completeOAuthSignup).toHaveBeenCalled();
      expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    }
  });
});
