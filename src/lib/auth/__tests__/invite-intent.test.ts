import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  INVITE_INTENT_COOKIE,
  INVITE_INTENT_TTL_SECONDS,
  inviteIntentCookieOptions,
  readInviteIntent,
  signInviteIntent,
  verifyInviteIntent,
} from '../invite-intent';
import { signPayload } from '../signed-payload';

beforeEach(() => vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'cle-de-test'));
afterEach(() => vi.unstubAllEnvs());

describe('cookie d invitation par lien', () => {
  it('porte identifiant, empreinte et date de pose (N2), relus tels quels', () => {
    const now = 1_800_000_000_000;
    const cookie = signInviteIntent('inv-1', 'empreinte', now);
    expect(verifyInviteIntent(cookie, now + 1000)).toEqual({
      invitationId: 'inv-1',
      tokenHash: 'empreinte',
      iat: now,
    });
  });

  it('expire apres 15 minutes', () => {
    const now = 1_800_000_000_000;
    const cookie = signInviteIntent('inv-1', 'empreinte', now);
    expect(verifyInviteIntent(cookie, now + INVITE_INTENT_TTL_SECONDS * 1000 + 1)).toBeNull();
  });

  it('refuse une signature falsifiee ou d un autre usage', () => {
    const cookie = signInviteIntent('inv-1', 'empreinte');
    expect(verifyInviteIntent(`${cookie.split('.')[0]}.AAAA`)).toBeNull();
    const autre = signPayload('attabl:recovery-marker:v1:', { invitationId: 'x' }, 60_000);
    expect(verifyInviteIntent(autre)).toBeNull();
    expect(verifyInviteIntent(undefined)).toBeNull();
  });

  it('options : httpOnly, SameSite=Lax, 15 min, Secure en production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(inviteIntentCookieOptions()).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 900,
    });
  });

  it('se lit dans l en-tete Cookie d une requete', () => {
    const cookie = signInviteIntent('inv-9', 'h9');
    const request = new Request('https://attabl.com/x', {
      headers: { cookie: `autre=1; ${INVITE_INTENT_COOKIE}=${encodeURIComponent(cookie)}` },
    });
    expect(readInviteIntent(request)?.invitationId).toBe('inv-9');
    expect(readInviteIntent(new Request('https://attabl.com/x'))).toBeNull();
  });

  it('F5 : un cookie mal forme vaut "pas de cookie", sans exception', () => {
    const malforme = new Request('https://attabl.com/x', {
      headers: { cookie: `${INVITE_INTENT_COOKIE}=%E0%A4%A` },
    });
    expect(() => readInviteIntent(malforme)).not.toThrow();
    expect(readInviteIntent(malforme)).toBeNull();
    // Temoin positif : le meme lecteur lit toujours un cookie valide.
    const valide = new Request('https://attabl.com/x', {
      headers: {
        cookie: `${INVITE_INTENT_COOKIE}=${encodeURIComponent(signInviteIntent('i', 'h'))}`,
      },
    });
    expect(readInviteIntent(valide)?.invitationId).toBe('i');
  });
});
