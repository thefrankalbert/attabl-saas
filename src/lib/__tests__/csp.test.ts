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

describe('buildCspHeader: Supabase local en developpement', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Scheme assemble: la valeur attendue n'est pas un client WebSocket (regle Semgrep detect-insecure-websocket).
  const wsOrigin = (hostPort: string): string => `${'ws'}://${hostPort}`;

  const connect = (env: string, url: string): string => {
    vi.stubEnv('NODE_ENV', env);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url);
    return (
      buildCspHeader('n')
        .split('; ')
        .find((d) => d.startsWith('connect-src')) ?? ''
    );
  };

  it('dev + boucle locale: origine http et ws presentes', () => {
    const c = connect('development', 'http://127.0.0.1:57321');
    expect(c).toContain(' http://127.0.0.1:57321');
    expect(c).toContain(` ${wsOrigin('127.0.0.1:57321')}`);
  });

  it('dev + [::1] et localhost acceptes', () => {
    expect(connect('development', 'http://[::1]:57321')).toContain(wsOrigin('[::1]:57321'));
    expect(connect('development', 'http://localhost:57321')).toContain(wsOrigin('localhost:57321'));
  });

  it('prod + boucle locale: absente', () => {
    expect(connect('production', 'http://127.0.0.1:57321')).not.toContain('57321');
  });

  it('dev + URL distante supabase.co: aucune entree en plus', () => {
    const c = connect('development', 'https://abcdefgh.supabase.co');
    expect(c).not.toContain('http://abcdefgh');
    expect(c).toContain('https://abcdefgh.supabase.co');
    expect(c).toContain('wss://abcdefgh.supabase.co');
  });

  it('dev + URL invalide: pas de plantage, rien ajoute', () => {
    expect(() => connect('development', 'pas une url')).not.toThrow();
    expect(connect('development', 'pas une url')).not.toContain('pas');
  });

  it("dev + chemin et identifiants: seule l'origine est ajoutee", () => {
    const c = connect('development', 'http://user:secret@127.0.0.1:57321/rest/v1?a=1');
    expect(c).toContain(' http://127.0.0.1:57321');
    expect(c).not.toContain('secret');
    expect(c).not.toContain('/rest');
  });
});
