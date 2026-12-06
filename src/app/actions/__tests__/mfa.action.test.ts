import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const etat = {
    adresse: { success: true, reset: 0 },
    paire: { success: true, reset: 0 },
    cles: [] as string[],
    user: null as null | { id: string; factors: unknown[] },
    verifyError: null as null | { code: string },
    /** Verdict du budget TOTP serre, par (compte, session du jeton). */
    session: { success: true, reset: 0 },
    /** Verdict du budget TOTP large, par compte. */
    compte: { success: true, reset: 0 },
    cleSession: [] as string[],
    cleCompte: [] as string[],
    sessionId: 'sess-A' as string | undefined,
    statut: 'non' as 'oui' | 'non' | 'erreur',
    claimsOk: true,
  };
  const challengeAndVerify = vi.fn(async () => ({ data: {}, error: etat.verifyError }));
  const unenroll = vi.fn(async () => ({ data: {}, error: null }));
  const enroll = vi.fn(async () => ({
    data: { id: 'f-created', totp: { uri: 'otpauth://totp/x', secret: 'SECRET', qr_code: '' } },
    error: null,
  }));
  const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const resetSession = vi.fn<(cle: string) => Promise<void>>(async () => undefined);
  return { etat, challengeAndVerify, unenroll, enroll, logger, resetSession };
});

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.7' }),
}));
vi.mock('@/lib/rate-limit', () => ({
  getClientIpFromHeaders: (hs: Headers) => hs.get('x-forwarded-for') ?? 'anonymous',
  loginAdresseLimiter: {
    check: vi.fn(async (k: string) => {
      h.etat.cles.push(k);
      return h.etat.adresse;
    }),
  },
  loginPaireLimiter: {
    check: vi.fn(async (k: string) => {
      h.etat.cles.push(k);
      return h.etat.paire;
    }),
  },
  mfaSessionLimiter: {
    check: vi.fn(async (k: string) => {
      h.etat.cleSession.push(k);
      return h.etat.session;
    }),
    resetUsedTokens: (k: string) => h.resetSession(k),
  },
  mfaCompteLimiter: {
    check: vi.fn(async (k: string) => {
      h.etat.cleCompte.push(k);
      return h.etat.compte;
    }),
  },
}));
vi.mock('@/lib/auth/require-super-admin', () => ({
  superAdminStatus: vi.fn(async () => h.etat.statut),
}));
vi.mock('@/lib/logger', () => ({ logger: h.logger }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: h.etat.user },
        error: h.etat.user ? null : { message: 'no session' },
      }),
      getClaims: async () =>
        h.etat.claimsOk
          ? { data: { claims: { session_id: h.etat.sessionId } }, error: null }
          : { data: null, error: { message: 'jeton illisible' } },
      mfa: { challengeAndVerify: h.challengeAndVerify, unenroll: h.unenroll, enroll: h.enroll },
    },
  }),
}));

import {
  actionDisableMfa,
  actionGetMfaStatus,
  actionStartMfaEnrollment,
  actionVerifyMfaCode,
} from '../mfa';

const VERIFIED = { id: 'f-ok', factor_type: 'totp', status: 'verified' };

describe('actions de double authentification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.etat.adresse = { success: true, reset: 0 };
    h.etat.paire = { success: true, reset: 0 };
    h.etat.cles = [];
    h.etat.user = { id: 'user-1', factors: [VERIFIED] };
    h.etat.verifyError = null;
    h.etat.session = { success: true, reset: 0 };
    h.etat.compte = { success: true, reset: 0 };
    h.etat.cleSession = [];
    h.etat.cleCompte = [];
    h.etat.sessionId = 'sess-A';
    h.etat.statut = 'non';
    h.etat.claimsOk = true;
  });

  it('code valide: succes', async () => {
    expect(await actionVerifyMfaCode({ code: '123 456' })).toEqual({ success: true });
    expect(h.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f-ok', code: '123456' });
  });

  it('code invalide (refuse par le serveur Auth): invalidCode', async () => {
    h.etat.verifyError = { code: 'mfa_verification_failed' };
    expect(await actionVerifyMfaCode({ code: '000000' })).toEqual({
      success: false,
      error: 'invalidCode',
    });
  });

  it('code mal forme: invalidInput, sans appel au serveur Auth', async () => {
    expect(await actionVerifyMfaCode({ code: '12ab' })).toEqual({
      success: false,
      error: 'invalidInput',
    });
    expect(h.challengeAndVerify).not.toHaveBeenCalled();
  });

  it('limiteur (compte, adresse) epuise: rateLimited, sans tester le code', async () => {
    h.etat.paire = { success: false, reset: 0 };
    expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
      success: false,
      error: 'rateLimited',
    });
    expect(h.challengeAndVerify).not.toHaveBeenCalled();
    // Budget propre a la double authentification, par compte ET adresse.
    expect(h.etat.cles).toContain('mfa:user-1:203.0.113.7');
  });

  it('limiteur par adresse epuise: rateLimited avant toute lecture', async () => {
    h.etat.adresse = { success: false, reset: 0 };
    expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
      success: false,
      error: 'rateLimited',
    });
    expect(h.challengeAndVerify).not.toHaveBeenCalled();
  });

  it('session expiree: unauthenticated', async () => {
    h.etat.user = null;
    expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
      success: false,
      error: 'unauthenticated',
    });
  });

  it('compte sans facteur: noFactor', async () => {
    h.etat.user = { id: 'user-1', factors: [] };
    expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
      success: false,
      error: 'noFactor',
    });
  });

  it('desactivation: code faux refuse, facteur garde', async () => {
    h.etat.verifyError = { code: 'mfa_verification_failed' };
    expect(await actionDisableMfa({ code: '000000' })).toEqual({
      success: false,
      error: 'invalidCode',
    });
    expect(h.unenroll).not.toHaveBeenCalled();
  });

  it('desactivation: code valide retire le facteur', async () => {
    expect(await actionDisableMfa({ code: '123456' })).toEqual({ success: true });
    expect(h.unenroll).toHaveBeenCalledWith({ factorId: 'f-ok' });
  });

  it('activation: rend uri et cle, sans les journaliser', async () => {
    h.etat.user = { id: 'user-1', factors: [] };
    const res = await actionStartMfaEnrollment();
    expect(res).toEqual({
      success: true,
      factorId: 'f-created',
      uri: 'otpauth://totp/x',
      secret: 'SECRET',
    });
    const journal = JSON.stringify([
      h.logger.info.mock.calls,
      h.logger.warn.mock.calls,
      h.logger.error.mock.calls,
    ]);
    expect(journal).not.toContain('SECRET');
    expect(journal).not.toContain('otpauth');
  });

  it('etat: active si facteur verifie', async () => {
    expect(await actionGetMfaStatus()).toEqual({ success: true, enabled: true });
    h.etat.user = null;
    expect(await actionGetMfaStatus()).toEqual({ success: false, error: 'unauthenticated' });
  });

  describe("budget TOTP (test d'intrusion M5)", () => {
    it('cle serree = (compte, session du jeton), cle large = compte, consommees avant le code', async () => {
      await actionVerifyMfaCode({ code: '123456' });
      expect(h.etat.cleSession).toEqual(['user-1:sess-A']);
      expect(h.etat.cleCompte).toEqual(['user-1']);
    });

    it('budget de session epuise: rateLimited, code JAMAIS verifie, budget large intact', async () => {
      h.etat.session = { success: false, reset: 0 };
      expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
        success: false,
        error: 'rateLimited',
      });
      expect(h.challengeAndVerify).not.toHaveBeenCalled();
      expect(h.etat.cleCompte).toEqual([]);
    });

    it('budget large epuise: rateLimited, code JAMAIS verifie', async () => {
      h.etat.compte = { success: false, reset: 0 };
      expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
        success: false,
        error: 'rateLimited',
      });
      expect(h.challengeAndVerify).not.toHaveBeenCalled();
    });

    it('code juste: le budget serre de la session est remis a zero', async () => {
      expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({ success: true });
      expect(h.resetSession).toHaveBeenCalledWith('user-1:sess-A');
    });

    it('mauvais code: pas de remise a zero', async () => {
      h.etat.verifyError = { code: 'mfa_verification_failed' };
      await actionVerifyMfaCode({ code: '000000' });
      expect(h.resetSession).not.toHaveBeenCalled();
    });

    it('session illisible (getClaims en echec): refus, pas de seau commun, code JAMAIS verifie', async () => {
      h.etat.claimsOk = false;
      expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
        success: false,
        error: 'failed',
      });
      expect(h.challengeAndVerify).not.toHaveBeenCalled();
      expect(h.etat.cleSession).toEqual([]);
    });

    it('session sans identifiant: refus aussi', async () => {
      h.etat.sessionId = undefined;
      expect(await actionVerifyMfaCode({ code: '123456' })).toEqual({
        success: false,
        error: 'failed',
      });
      expect(h.challengeAndVerify).not.toHaveBeenCalled();
    });

    it('une autre session a son propre budget serre', async () => {
      h.etat.sessionId = 'sess-B';
      await actionVerifyMfaCode({ code: '123456' });
      expect(h.etat.cleSession).toEqual(['user-1:sess-B']);
    });

    it('desactivation: memes budgets, consommes avant le code', async () => {
      h.etat.session = { success: false, reset: 0 };
      expect(await actionDisableMfa({ code: '123456' })).toEqual({
        success: false,
        error: 'rateLimited',
      });
      expect(h.challengeAndVerify).not.toHaveBeenCalled();
    });
  });

  describe('N1: un compte plateforme ne retire pas son facteur', () => {
    it('compte plateforme vivant, code valide: platformAccount, facteur GARDE', async () => {
      h.etat.statut = 'oui';
      expect(await actionDisableMfa({ code: '123456' })).toEqual({
        success: false,
        error: 'platformAccount',
      });
      expect(h.challengeAndVerify).toHaveBeenCalled();
      expect(h.unenroll).not.toHaveBeenCalled();
      expect(h.resetSession).not.toHaveBeenCalled();
    });

    it('compte plateforme, code FAUX: invalidCode (le refus ne revele rien avant le code)', async () => {
      h.etat.statut = 'oui';
      h.etat.verifyError = { code: 'mfa_verification_failed' };
      expect(await actionDisableMfa({ code: '000000' })).toEqual({
        success: false,
        error: 'invalidCode',
      });
    });

    it('lecture du statut en echec: refus ferme, facteur GARDE', async () => {
      h.etat.statut = 'erreur';
      expect(await actionDisableMfa({ code: '123456' })).toEqual({
        success: false,
        error: 'failed',
      });
      expect(h.unenroll).not.toHaveBeenCalled();
    });

    it('compte ordinaire (temoin): le facteur est retire', async () => {
      expect(await actionDisableMfa({ code: '123456' })).toEqual({ success: true });
      expect(h.unenroll).toHaveBeenCalledWith({ factorId: 'f-ok' });
    });
  });
});
