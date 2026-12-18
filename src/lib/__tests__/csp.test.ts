import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildCspHeader } from '../csp';

/** Directives verrouillees apres le scan OWASP ZAP du 2026-11-20. */
describe('buildCspHeader en production', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const directives = (): string[] => {
    vi.stubEnv('NODE_ENV', 'production');
    return buildCspHeader('nonce-test').split('; ');
  };

  it("interdit d'afficher l'application dans un cadre d'un autre site", () => {
    expect(directives()).toContain("frame-ancestors 'none'");
  });

  it("n'autorise jamais eval (le polyfill vm d'une dependance en contient un)", () => {
    // Mot-cle exact, guillemets compris: 'wasm-unsafe-eval' (decodeur QR en
    // WebAssembly) n'autorise que la compilation WASM, pas eval().
    expect(directives().join('; ')).not.toContain("'unsafe-eval'");
  });

  it('autorise la compilation WebAssembly du decodeur QR', () => {
    const script = directives().find((d) => d.startsWith('script-src')) ?? '';
    expect(script).toContain("'wasm-unsafe-eval'");
  });

  it('garde les directives sans repli vers default-src', () => {
    const all = directives();
    expect(all).toContain("base-uri 'none'");
    expect(all).toContain("form-action 'self'");
    expect(all).toContain("object-src 'none'");
  });

  it('envoie les violations a la route de rapports (audit K3.16)', () => {
    expect(directives()).toContain('report-uri /api/csp-report');
  });

  it("n'autorise plus d'appel du navigateur vers le service de taux de change", () => {
    const connect = directives().find((d) => d.startsWith('connect-src')) ?? '';
    expect(connect).not.toContain('exchangerate-api.com');
  });

  const section = (name: string): string => directives().find((d) => d.startsWith(name)) ?? '';

  it('L4-B6: epingle l hote Supabase du projet, plus de joker *.supabase.co', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefgh.supabase.co');
    const connect = section('connect-src');
    expect(connect).toContain('https://abcdefgh.supabase.co');
    expect(connect).toContain('wss://abcdefgh.supabase.co');
    expect(connect).not.toContain('*.supabase.co');
    expect(section('img-src')).toContain('https://abcdefgh.supabase.co');
    expect(section('img-src')).not.toContain('*.supabase.co');
  });

  it('temoin: sans variable (build nu), le joker sert de repli', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    expect(section('connect-src')).toContain('wss://*.supabase.co');
  });

  it('L5-B2: plus de *.sentry.io ni de cdn.jsdelivr.net (tunnel /monitoring, aucun usage)', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefgh.supabase.co');
    const all = directives().join('; ');
    expect(all).not.toContain('sentry.io');
    expect(all).not.toContain('jsdelivr');
  });
});
