import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  daily: vi.fn(),
  validateTokenHash: vi.fn(),
  convert: vi.fn(),
  send: vi.fn(),
  auditLog: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  invitationValidateLimiter: { check: h.validate },
  invitationTenantDailyLimiter: { check: h.daily },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { name: 'Jardin', logo_url: null } }) }),
      }),
    }),
  }),
}));
vi.mock('@/services/invitation.service', () => ({
  createInvitationService: () => ({ validateTokenHash: h.validateTokenHash }),
}));
vi.mock('@/services/invitation-link.service', () => ({
  createInvitationLinkService: () => ({ convertLinkToEmail: h.convert }),
}));
vi.mock('@/services/email.service', () => ({ sendInvitationEmail: h.send }));
vi.mock('@/services/audit.service', () => ({ createAuditService: () => ({ log: h.auditLog }) }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (k: string) => k) }));
vi.mock('@/lib/billing/tenant-lock-response', () => ({
  tenantLockResponse: vi.fn(async () => null),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { POST } from '../invitations/link/email/route';
import { ServiceError } from '@/services/errors';
import { hashInvitationToken } from '@/lib/invitation-token';

const TOKEN = 'e'.repeat(64);
const NEW_TOKEN = 'f'.repeat(64);
const ok = { success: true, limit: 30, remaining: 29, reset: 0 };

function req(body: unknown): Request {
  return new Request('https://attabl.com/api/invitations/link/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'https://attabl.com' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://attabl.com');
  h.validate.mockResolvedValue(ok);
  h.daily.mockResolvedValue(ok);
  h.validateTokenHash.mockResolvedValue({ id: 'inv-1', tenant_id: 't-1', canal: 'lien' });
  h.send.mockResolvedValue(true);
});

describe('POST /api/invitations/link/email (conception A.4)', () => {
  const body = { token: TOKEN, email: 'Awa@Gmail.com', phone: '+226 70 12 34 56' };

  it('conversion : e-mail envoye a l adresse saisie, avec le NOUVEAU jeton en #t=', async () => {
    h.convert.mockResolvedValue({
      outcome: 'converted',
      invitation: { id: 'inv-1', postes: ['waiter'] },
      token: NEW_TOKEN,
    });
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    expect(h.convert).toHaveBeenCalledWith(
      expect.objectContaining({
        oldTokenHash: hashInvitationToken(TOKEN),
        email: 'awa@gmail.com',
        phone: '+22670123456',
      }),
    );
    expect(h.send).toHaveBeenCalledWith(
      'awa@gmail.com',
      expect.objectContaining({
        inviteUrl: `https://attabl.com/auth/accept-invite#t=${NEW_TOKEN}`,
      }),
    );
  });

  it('reponse IDENTIQUE quand la conversion est refusee, et aucun e-mail', async () => {
    h.convert.mockResolvedValue({
      outcome: 'converted',
      invitation: { id: 'inv-1', postes: ['waiter'] },
      token: NEW_TOKEN,
    });
    const reussie = await (await POST(req(body))).json();
    vi.clearAllMocks();
    h.validate.mockResolvedValue(ok);
    h.daily.mockResolvedValue(ok);
    h.validateTokenHash.mockResolvedValue({ id: 'inv-1', tenant_id: 't-1', canal: 'lien' });
    h.convert.mockResolvedValue({ outcome: 'refused' });
    const refusee = await POST(req(body));
    expect(refusee.status).toBe(200);
    expect(await refusee.json()).toEqual(reussie);
    expect(h.send).not.toHaveBeenCalled();
  });

  it('lien inconnu ou deja converti : 404 ; expire : 410', async () => {
    h.validateTokenHash.mockRejectedValueOnce(new ServiceError('x', 'NOT_FOUND'));
    expect((await POST(req(body))).status).toBe(404);
    h.validateTokenHash.mockRejectedValueOnce(new ServiceError('x', 'VALIDATION'));
    expect((await POST(req(body))).status).toBe(410);
    expect(h.convert).not.toHaveBeenCalled();
  });

  it('invitation deja e-mail : 404, rien converti', async () => {
    h.validateTokenHash.mockResolvedValue({ id: 'inv-1', tenant_id: 't-1', canal: 'email' });
    expect((await POST(req(body))).status).toBe(404);
    expect(h.convert).not.toHaveBeenCalled();
  });

  it('plafond quotidien du restaurant : 429 avant toute conversion', async () => {
    h.daily.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req(body))).status).toBe(429);
    expect(h.convert).not.toHaveBeenCalled();
  });

  it('limiteur de validation, cle = jeton : 429', async () => {
    h.validate.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req(body))).status).toBe(429);
    expect(h.validate).toHaveBeenCalledWith(TOKEN);
  });

  it('adresse invalide : 400', async () => {
    expect((await POST(req({ token: TOKEN, email: 'pas-une-adresse' }))).status).toBe(400);
  });
});
