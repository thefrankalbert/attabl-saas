import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  isMfaSatisfied: vi.fn(),
  guard: vi.fn(),
  manage: vi.fn(),
  daily: vi.fn(),
  createLink: vi.fn(),
  auditLog: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  invitationManageLimiter: { check: h.manage },
  invitationTenantDailyLimiter: { check: h.daily },
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: h.getUser } })),
}));
vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: h.isMfaSatisfied,
  MFA_REQUIRED_CODE: 'MFA_REQUIRED',
  MFA_REQUIRED_MESSAGE: 'Double authentification requise',
}));
vi.mock('@/lib/auth/invitation-creation-guard', () => ({ guardInvitationCreation: h.guard }));
vi.mock('@/services/invitation-link.service', () => ({
  createInvitationLinkService: () => ({ createLinkInvitation: h.createLink }),
}));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: h.auditLog }) }));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { POST } from '../invitations/link/route';
import { NextResponse } from 'next/server';
import { ServiceError } from '@/services/errors';

const TOKEN = 'd'.repeat(64);
const adminClient = {
  from: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: { name: 'Jardin' } }) }) }),
  }),
};

function req(body: unknown): Request {
  return new Request('https://attabl.com/api/invitations/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'https://attabl.com' },
    body: JSON.stringify(body),
  });
}

const ok = { success: true, limit: 30, remaining: 29, reset: Date.now() + 1000 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://attabl.com');
  h.manage.mockResolvedValue(ok);
  h.daily.mockResolvedValue(ok);
  h.getUser.mockResolvedValue({ data: { user: { id: 'u-mgr', email: 'mgr@x.com' } } });
  h.isMfaSatisfied.mockResolvedValue(true);
  h.guard.mockResolvedValue({
    ok: true,
    tenantId: 't-1',
    actor: { adminUserId: 'au-mgr', postes: ['manager'], isOwner: false, levels: {} },
    adminClient,
  });
  h.createLink.mockResolvedValue({
    invitation: {
      id: 'inv-1',
      canal: 'lien',
      prenom_prevu: 'Awa',
      postes: ['waiter'],
      status: 'pending',
    },
    token: TOKEN,
  });
});

describe('POST /api/invitations/link', () => {
  it('sans session : 401', async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(req({ postes: ['waiter'] }))).status).toBe(401);
    expect(h.createLink).not.toHaveBeenCalled();
  });

  it('double authentification non satisfaite : 403 MFA_REQUIRED', async () => {
    h.isMfaSatisfied.mockResolvedValue(false);
    const res = await POST(req({ postes: ['waiter'] }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('MFA_REQUIRED');
  });

  it('limiteur de gestion : 429', async () => {
    h.manage.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req({ postes: ['waiter'] }))).status).toBe(429);
  });

  it('poste proprietaire refuse par le schema : 400', async () => {
    expect((await POST(req({ postes: ['owner'] }))).status).toBe(400);
    expect(h.guard).not.toHaveBeenCalled();
  });

  it('la garde commune refuse (sans team.manage, canGrantPostes, reglage par un non-proprietaire, coupure, PLAN_LIMIT) : sa reponse est rendue telle quelle', async () => {
    for (const [status, body] of [
      [403, { error: 'Acces refuse' }],
      [400, { error: 'Limite', code: 'PLAN_LIMIT' }],
      [423, { error: 'coupe' }],
    ] as const) {
      h.guard.mockResolvedValueOnce({ ok: false, response: NextResponse.json(body, { status }) });
      const res = await POST(
        req({ postes: ['waiter'], permission_overrides: { 'orders.pay': true } }),
      );
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual(body);
    }
    expect(h.createLink).not.toHaveBeenCalled();
    // Le reglage par personne est transmis a la garde (proprietaire seul).
    expect(h.guard).toHaveBeenCalledWith(expect.anything(), 'u-mgr', ['waiter'], {
      'orders.pay': true,
    });
  });

  it('plafond quotidien partage : 429 DAILY_LIMIT', async () => {
    h.daily.mockResolvedValue({ ...ok, success: false });
    const res = await POST(req({ postes: ['waiter'] }));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { code: string }).code).toBe('DAILY_LIMIT');
    expect(h.createLink).not.toHaveBeenCalled();
  });

  it('plafond de 20 liens : 400 LINK_LIMIT', async () => {
    h.createLink.mockRejectedValue(
      new ServiceError('20 liens', 'VALIDATION', { reason: 'LINK_LIMIT' }),
    );
    const res = await POST(req({ postes: ['waiter'] }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('LINK_LIMIT');
  });

  it('201 : lien en #t=, lien WhatsApp, jamais d empreinte ; invitant = ligne de membre', async () => {
    const res = await POST(req({ postes: ['waiter'], first_name: 'Awa' }));
    expect(res.status).toBe(201);
    // Temoin : la creation consomme TOUJOURS une unite du plafond quotidien (le
    // lien la paye ; la conversion en e-mail ne la recompte pas).
    expect(h.daily).toHaveBeenCalledTimes(1);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.url).toBe(`https://attabl.com/auth/accept-invite#t=${TOKEN}`);
    expect(String(json.whatsappUrl)).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(decodeURIComponent(String(json.whatsappUrl))).toContain('Bonjour Awa');
    expect(JSON.stringify(json)).not.toContain('token_hash');
    expect(h.createLink).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't-1', invitedBy: 'au-mgr', firstName: 'Awa' }),
    );
    // Le journal n'a ni le jeton ni le lien.
    expect(JSON.stringify(h.auditLog.mock.calls)).not.toContain(TOKEN);
  });
});
