import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleControleSupabase } from '../turnstile-client';

afterEach(() => vi.unstubAllEnvs());

describe('cleControleSupabase', () => {
  it('variable absente: la cle habituelle, controle non invisible (comportement d avant)', () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE', '');
    expect(cleControleSupabase('cle-app')).toEqual({ siteKey: 'cle-app', invisible: false });
  });

  it('variable presente: la cle invisible, controle invisible', () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY_INVISIBLE', ' cle-invisible ');
    expect(cleControleSupabase('cle-app')).toEqual({ siteKey: 'cle-invisible', invisible: true });
  });
});
