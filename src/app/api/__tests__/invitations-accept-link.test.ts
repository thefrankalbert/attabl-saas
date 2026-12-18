import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  signOut: vi.fn(),
  isMfaSatisfied: vi.fn(),
  validateTokenHash: vi.fn(),
  acceptLinkInvitation: vi.fn(),
  deleteFresh: vi.fn(),
  inviterRow: { data: null as unknown },
  tenantLock: vi.fn(),
  tenantGuard: vi.fn(),
  auditLog: vi.fn(),
  limiter: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  invitationAcceptLimiter: { check: h.limiter },
  getClientIp: vi.fn().mockReturnValue('10.0.0.1'),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: h.getUser, signOut: h.signOut } })),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = async () => h.inviterRow;
    return { from: () => chain };
  }),
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: h.isMfaSatisfied,
  MFA_REQUIRED_CODE: 'MFA_REQUIRED',
  MFA_REQUIRED_MESSAGE: 'Double authentification requise',
}));
vi.mock('@/services/invitation.service', () => ({
  createInvitationService: () => ({ validateTokenHash: h.validateTokenHash }),
}));
vi.mock('@/services/invitation-link.service', () => ({
  createInvitationLinkService: () => ({
    acceptLinkInvitation: h.acceptLinkInvitation,
    deleteFreshOrphanAccount: h.deleteFresh,
  }),
}));
vi.mock('@/lib/billing/tenant-lock-response', () => ({ tenantLockResponse: h.tenantLock }));
vi.mock('@/lib/auth/invitation-acceptance-guard', () => ({
  assertTenantAcceptsMember: h.tenantGuard,
}));
vi.mock('@/services/audit.service', () => ({
  createAuditService: () => ({ log: h.auditLog }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { POST, DELETE } from '../invitations/accept-link/route';
import { ServiceError } from '@/services/errors';
import { INVITE_INTENT_COOKIE, signInviteIntent } from '@/lib/auth/invite-intent';
import { hashInvitationToken } from '@/lib/invitation-token';
import { NextResponse } from 'next/server';

const TOKEN = 'c'.repeat(64);
const LINK = {
  id: 'inv-1',
  tenant_id: 't-1',
  canal: 'lien',
  postes: ['waiter'],
  invited_by: 'au-mgr',
};
const USER = {
  id: 'u-awa',
  email: 'awa@gmail.com',
  email_confirmed_at: '2026-12-05T10:00:00Z',
  created_at: '2026-12-05T10:00:00Z',
  user_metadata: { full_name: 'Awa Traore' },
};

function req(body: unknown, cookie?: string): Request {
  return new Request('https://attabl.com/api/invitations/accept-link', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      origin: 'https://attabl.com',
      ...(cookie ? { cookie: `${INVITE_INTENT_COOKIE}=${cookie}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'cle-de-test');
  h.limiter.mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: 0 });
  h.getUser.mockResolvedValue({ data: { user: USER } });
  h.isMfaSatisfied.mockResolvedValue(true);
  h.validateTokenHash.mockResolvedValue({ ...LINK });
  h.acceptLinkInvitation.mockResolvedValue({ tenantSlug: 'jardin', tenantId: 't-1' });
  h.inviterRow = { data: null };
  h.tenantLock.mockResolvedValue(null);
  h.tenantGuard.mockResolvedValue(undefined);
  h.deleteFresh.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/invitations/accept-link', () => {
  it('sans session : 401, rien d accepte', async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(401);
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it('compte a facteur en aal1 : 403 MFA_REQUIRED (temoin : aal2 passe)', async () => {
    h.isMfaSatisfied.mockResolvedValue(false);
    const refus = await POST(req({ token: TOKEN }));
    expect(refus.status).toBe(403);
    expect(((await refus.json()) as { code: string }).code).toBe('MFA_REQUIRED');
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();

    h.isMfaSatisfied.mockResolvedValue(true);
    const ok = await POST(req({ token: TOKEN }));
    expect(ok.status).toBe(200);
  });

  it('mot de passe a definir (password_step) : 403 password_reset_required, pas MFA_REQUIRED', async () => {
    h.getUser.mockResolvedValue({
      data: { user: { ...USER, app_metadata: { password_step: 'recovery' } } },
    });
    const refus = await POST(req({ token: TOKEN }));
    expect(refus.status).toBe(403);
    expect(((await refus.json()) as { code: string }).code).toBe('password_reset_required');
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it('adresse non confirmee : refus', async () => {
    h.getUser.mockResolvedValue({ data: { user: { ...USER, email_confirmed_at: null } } });
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(403);
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it('session de l invitant : refus INVITER_SELF', async () => {
    h.inviterRow = { data: { id: 'au-mgr' } };
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('INVITER_SELF');
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it('restaurant coupe : la reponse de coupure, rien d accepte', async () => {
    h.tenantLock.mockResolvedValue(NextResponse.json({ error: 'coupe' }, { status: 423 }));
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(423);
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it.each([
    ['restaurant inactif', new ServiceError("Ce restaurant n'accepte plus", 'CONFLICT'), 409],
    ['plan plein', new ServiceError('Limite du plan', 'VALIDATION'), 400],
  ])('%s : refus, rien d accepte', async (_cas, err, status) => {
    h.tenantGuard.mockRejectedValue(err);
    const res = await POST(req({ token: TOKEN }));
    expect(res.status).toBe(status);
    expect(h.acceptLinkInvitation).not.toHaveBeenCalled();
  });

  it('succes par le jeton du fragment : empreinte, identite de la SESSION, cookie efface', async () => {
    const res = await POST(req({ token: TOKEN, phone: '+226 70 12 34 56' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, tenantSlug: 'jardin' });
    expect(h.validateTokenHash).toHaveBeenCalledWith(hashInvitationToken(TOKEN), undefined);
    // M3 : le limiteur ne recoit que l'empreinte du jeton, jamais le jeton brut.
    expect(h.limiter).toHaveBeenCalledWith(`${hashInvitationToken(TOKEN)}:10.0.0.1`);
    expect(h.limiter).not.toHaveBeenCalledWith(expect.stringContaining(TOKEN));
    expect(h.acceptLinkInvitation).toHaveBeenCalledWith(expect.objectContaining({ id: 'inv-1' }), {
      tokenHash: hashInvitationToken(TOKEN),
      userId: 'u-awa',
      email: 'awa@gmail.com',
      fullName: 'Awa Traore',
      phone: '+22670123456',
    });
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect(h.auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ event: 'invitation_accepted', canal: 'lien' }),
      }),
    );
  });

  it('sans jeton : lit le cookie signe et cle le limiteur sur l invitation + IP (N3)', async () => {
    const cookie = signInviteIntent('inv-1', 'empreinte-cookie');
    const res = await POST(req({}, cookie));
    expect(res.status).toBe(200);
    expect(h.validateTokenHash).toHaveBeenCalledWith('empreinte-cookie', 'inv-1');
    expect(h.limiter).toHaveBeenCalledWith('invitation:inv-1:10.0.0.1');
  });

  it('ni jeton ni cookie : 404, limiteur jamais appele avec une cle vide', async () => {
    const res = await POST(req({}));
    expect(res.status).toBe(404);
    expect(h.limiter).not.toHaveBeenCalled();
  });

  it('refus definitif apres un compte Google neuf (cookie) : compte supprime sous conditions', async () => {
    const iat = Date.now();
    h.acceptLinkInvitation.mockRejectedValue(
      new ServiceError('plus le droit', 'CONFLICT', { reason: 'INVITER_NOT_ALLOWED' }),
    );
    const res = await POST(req({}, signInviteIntent('inv-1', 'e', iat)));
    expect(res.status).toBe(409);
    expect(h.deleteFresh).toHaveBeenCalledWith('u-awa', USER.created_at, iat);
  });

  it('M2 : panne de lecture de l invitant (INTERNAL) : le compte Google neuf N EST PAS supprime, reessayable', async () => {
    const iat = Date.now();
    h.acceptLinkInvitation.mockRejectedValue(
      new ServiceError('Reessayez dans un instant', 'INTERNAL', {
        reason: 'INVITER_CHECK_UNAVAILABLE',
      }),
    );
    const res = await POST(req({}, signInviteIntent('inv-1', 'e', iat)));
    expect(res.status).toBe(500);
    expect(((await res.json()) as { code?: string }).code).toBe('INVITER_CHECK_UNAVAILABLE');
    expect(h.deleteFresh).not.toHaveBeenCalled();
  });

  it('temoin : refus par le jeton du fragment (compte deja la) : aucune suppression', async () => {
    h.acceptLinkInvitation.mockRejectedValue(new ServiceError('deja', 'CONFLICT'));
    await POST(req({ token: TOKEN }));
    expect(h.deleteFresh).not.toHaveBeenCalled();
  });

  it('corps non JSON : 415', async () => {
    const res = await POST(
      new Request('https://attabl.com/api/invitations/accept-link', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', origin: 'https://attabl.com' },
        body: 'x',
      }),
    );
    expect(res.status).toBe(415);
  });
});

describe('DELETE /api/invitations/accept-link ("Annuler")', () => {
  it('ferme la session, supprime le compte neuf sous conditions, efface le cookie', async () => {
    const iat = Date.now();
    const res = await DELETE(
      new Request('https://attabl.com/api/invitations/accept-link', {
        method: 'DELETE',
        headers: {
          origin: 'https://attabl.com',
          cookie: `${INVITE_INTENT_COOKIE}=${signInviteIntent('inv-1', 'e', iat)}`,
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(h.signOut).toHaveBeenCalled();
    expect(h.deleteFresh).toHaveBeenCalledWith('u-awa', USER.created_at, iat);
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });

  it('F7 : le niveau de double authentification est lu AVANT la fermeture de la session', async () => {
    const order: string[] = [];
    h.isMfaSatisfied.mockImplementation(async () => {
      order.push('mfa');
      return true;
    });
    h.signOut.mockImplementation(async () => {
      order.push('signOut');
    });
    await DELETE(
      new Request('https://attabl.com/api/invitations/accept-link', {
        method: 'DELETE',
        headers: {
          origin: 'https://attabl.com',
          cookie: `${INVITE_INTENT_COOKIE}=${signInviteIntent('inv-1', 'e', Date.now())}`,
        },
      }),
    );
    expect(order).toEqual(['mfa', 'signOut']);
  });

  it('F7 temoin negatif : un compte dont le niveau n est pas satisfait n est jamais supprime', async () => {
    h.isMfaSatisfied.mockResolvedValue(false);
    await DELETE(
      new Request('https://attabl.com/api/invitations/accept-link', {
        method: 'DELETE',
        headers: {
          origin: 'https://attabl.com',
          cookie: `${INVITE_INTENT_COOKIE}=${signInviteIntent('inv-1', 'e', Date.now())}`,
        },
      }),
    );
    expect(h.signOut).toHaveBeenCalled();
    expect(h.deleteFresh).not.toHaveBeenCalled();
  });

  it('sans cookie : simple deconnexion, aucun compte supprime', async () => {
    await DELETE(
      new Request('https://attabl.com/api/invitations/accept-link', {
        method: 'DELETE',
        headers: { origin: 'https://attabl.com' },
      }),
    );
    expect(h.signOut).toHaveBeenCalled();
    expect(h.deleteFresh).not.toHaveBeenCalled();
  });
});
