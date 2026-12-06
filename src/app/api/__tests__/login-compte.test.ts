import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';

/**
 * Limite PAR COMPTE de /api/login (test d'intrusion super administrateur, H1).
 * La decision est prise AVANT tout appel a Supabase: un budget epuise sans la
 * marque de l'adresse rend 429 sans qu'aucun mot de passe soit teste.
 */

const h = vi.hoisted(() => ({
  compte: { success: true, reset: 0 },
  appareil: { success: true, reset: 0 },
  clesCompte: [] as string[],
  clesAppareil: [] as string[],
}));

vi.mock('@/lib/csrf', () => ({ verifyOrigin: vi.fn().mockReturnValue(null) }));
vi.mock('@/lib/rate-limit', () => ({
  loginPaireLimiter: { check: vi.fn(async () => ({ success: true, reset: 0 })) },
  loginAdresseLimiter: { check: vi.fn(async () => ({ success: true, reset: 0 })) },
  loginCompteLimiter: {
    check: vi.fn(async (cle: string) => {
      h.clesCompte.push(cle);
      return h.compte;
    }),
  },
  loginAppareilLimiter: {
    check: vi.fn(async (cle: string) => {
      h.clesAppareil.push(cle);
      return h.appareil;
    }),
    resetUsedTokens: vi.fn(),
  },
  getClientIpBrute: vi.fn().mockReturnValue('127.0.0.1'),
  grouperAdresse: (ip: string) => ip,
  cleCompte: (email: string) =>
    createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32),
  minutesAvantLiberation: () => 7,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn().mockResolvedValue((k: string) => k),
}));
vi.mock('@/lib/honeypot', () => ({ isHoneypotTriggered: vi.fn().mockReturnValue(false) }));
vi.mock('@/lib/turnstile', () => ({ verifyTurnstileToken: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

import { POST } from '../login/route';
import { createClient } from '@/lib/supabase/server';
import { cleCompte } from '@/lib/rate-limit';
import {
  APPAREIL_CONNU_COOKIE,
  estAdresseConnue,
  marquerAppareilConnu,
} from '@/lib/auth/appareil-connu';

const VICTIME = 'victime@exemple.test';
const AUTRE = 'attaquant@exemple.test';

function supabaseSimule() {
  const signInWithPassword = vi
    .fn()
    .mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  vi.mocked(createClient).mockResolvedValue({
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    auth: { signInWithPassword },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: [] }) }),
    }),
  } as never);
  return signInWithPassword;
}

function requete(email: string, cookie?: string, extra: Record<string, unknown> = {}): Request {
  return new Request('http://localhost:3000/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      origin: 'http://localhost:3000',
      ...(cookie ? { cookie: `${APPAREIL_CONNU_COOKIE}=${cookie}` } : {}),
    },
    body: JSON.stringify({ email, password: 'motdepasse', ...extra }),
  });
}

/** Cookie d'appareil connu qui porte la marque d'adresse de ces comptes. */
function cookieMarque(...emails: string[]): string {
  let cookie: string | undefined;
  for (const [i, email] of emails.entries()) {
    cookie = marquerAppareilConnu(cookie, `user-${i}`, Date.now(), cleCompte(email));
  }
  return cookie as string;
}

describe('POST /api/login - limite par compte', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'cle-de-test-service-role';
    h.compte = { success: true, reset: 0 };
    h.appareil = { success: true, reset: 0 };
    h.clesCompte = [];
    h.clesAppareil = [];
  });

  it('budget disponible (temoin): la connexion suit son cours', async () => {
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME));
    expect(res.status).toBe(200);
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(h.clesCompte).toEqual([cleCompte(VICTIME)]);
  });

  it('budget epuise SANS marque: 429 immediat, signInWithPassword JAMAIS appele, aucun cookie', async () => {
    h.compte = { success: false, reset: 0 };
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe('loginRestricted');
    expect(signIn).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(h.clesAppareil).toEqual([]);
  });

  it('budget epuise, cookie illisible ou signe pour rien: toujours 429 sans appel a Supabase', async () => {
    h.compte = { success: false, reset: 0 };
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME, 'cookie.invalide'));
    expect(res.status).toBe(429);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('secret de signature manquant: appareil inconnu, 429, jamais une exception', async () => {
    h.compte = { success: false, reset: 0 };
    const cookie = cookieMarque(VICTIME);
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME, cookie));
    expect(res.status).toBe(429);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('cookie copie (marque d un AUTRE compte) + budget de la victime epuise: 429, budget de la victime inchange', async () => {
    h.compte = { success: false, reset: 0 };
    const signIn = supabaseSimule();
    // L'attaquant se connecte a SON compte: son cookie porte sa marque, pas celle de la victime.
    const res = await POST(requete(VICTIME, cookieMarque(AUTRE)));
    expect(res.status).toBe(429);
    expect(signIn).not.toHaveBeenCalled();
    // Aucun budget d'appareil consomme, aucune remise a zero possible: le cookie ne change rien.
    expect(h.clesAppareil).toEqual([]);
  });

  it('budget epuise AVEC la marque: chemin normal sous le budget d appareil, cle = compte seul', async () => {
    h.compte = { success: false, reset: 0 };
    const signIn = supabaseSimule();
    const cookie = cookieMarque(VICTIME);
    const res = await POST(requete(VICTIME, cookie));
    expect(res.status).toBe(200);
    expect(signIn).toHaveBeenCalledTimes(1);
    // Cle du budget d'appareil: l'empreinte du compte, JAMAIS le cookie.
    expect(h.clesAppareil).toEqual([cleCompte(VICTIME)]);
    expect(h.clesAppareil[0]).not.toContain(cookie);
  });

  it('budget d appareil epuise (marque presente): 429 avec delai, sans appel a Supabase', async () => {
    h.compte = { success: false, reset: 0 };
    h.appareil = { success: false, reset: 0 };
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME, cookieMarque(VICTIME)));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe('rateLimitedMinutes');
    expect(signIn).not.toHaveBeenCalled();
  });

  it('connexion reussie: le cookie repose porte la marque d adresse ET garde les anciennes', async () => {
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME, cookieMarque(AUTRE)));
    expect(res.status).toBe(200);
    expect(signIn).toHaveBeenCalled();
    const pose = res.headers.get('set-cookie') ?? '';
    const valeur = new RegExp(`${APPAREIL_CONNU_COOKIE}=([^;]+)`).exec(pose)?.[1] ?? '';
    expect(valeur).not.toBe('');
    const charge = JSON.parse(Buffer.from(valeur.split('.')[0], 'base64url').toString('utf8')) as {
      m: string[];
      a: string[];
    };
    // Marque de la victime posee, ancienne marque (autre compte) conservee.
    expect(charge.a).toEqual([cleCompte(VICTIME).slice(0, 16), cleCompte(AUTRE).slice(0, 16)]);
    expect(estAdresseConnue(valeur, cleCompte(VICTIME))).toBe(true);
    expect(estAdresseConnue(valeur, cleCompte(AUTRE))).toBe(true);
  });

  it('captchaToken hors norme (plus de 2048 caracteres): 400 par zod, aucun appel a Supabase', async () => {
    const signIn = supabaseSimule();
    const res = await POST(requete(VICTIME, undefined, { captchaToken: 'x'.repeat(2049) }));
    expect(res.status).toBe(400);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('second jeton Turnstile: transmis a Supabase en options.captchaToken, absent sinon', async () => {
    const signIn = supabaseSimule();
    await POST(requete(VICTIME, undefined, { captchaToken: 'jeton-b' }));
    expect(signIn).toHaveBeenLastCalledWith({
      email: VICTIME,
      password: 'motdepasse',
      options: { captchaToken: 'jeton-b' },
    });
    await POST(requete(VICTIME));
    expect(signIn).toHaveBeenLastCalledWith({ email: VICTIME, password: 'motdepasse' });
  });
});
