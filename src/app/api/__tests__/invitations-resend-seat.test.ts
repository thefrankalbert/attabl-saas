import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';

const h = vi.hoisted(() => ({
  existing: vi.fn(),
  seat: vi.fn(),
  resend: vi.fn(),
}));

vi.mock('@/lib/auth/mfa-assurance', () => ({
  isMfaSatisfied: vi.fn().mockResolvedValue(true),
  MFA_REQUIRED_CODE: 'MFA',
  MFA_REQUIRED_MESSAGE: 'mfa',
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn(() => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.single = () => h.existing();
      return q;
    }),
  })),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/rate-limit', () => ({
  invitationManageLimiter: { check: vi.fn().mockResolvedValue({ success: true }) },
  invitationTenantDailyLimiter: { check: vi.fn().mockResolvedValue({ success: true }) },
  getClientIp: () => '1.1.1.1',
}));
vi.mock('@/lib/csrf', () => ({ verifyOrigin: () => null }));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn().mockResolvedValue((k: string) => k),
}));
vi.mock('@/lib/billing/tenant-lock-response', () => ({
  tenantLockResponse: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/auth/invitation-authority', () => ({
  canManageInvitation: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/auth/invitation-creation-guard', () => ({ checkInvitationSeat: h.seat }));
vi.mock('@/services/invitation.service', () => ({
  createInvitationService: () => ({ resendInvitation: h.resend }),
}));
vi.mock('@/services/invitation-link.service', () => ({ createInvitationLinkService: vi.fn() }));
vi.mock('@/services/email.service', () => ({
  sendInvitationEmail: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/invite-whatsapp', () => ({
  buildInviteUrl: () => 'https://x/#t=1',
  buildInviteWhatsAppUrl: () => 'https://wa',
}));

import { POST } from '../invitations/[id]/resend/route';

const ID = '11111111-1111-4111-8111-111111111111';
const ctx = { params: Promise.resolve({ id: ID }) };
const call = () => POST(new Request('http://localhost/x', { method: 'POST' }), ctx);

const row = (over: Record<string, unknown>) => ({
  data: {
    tenant_id: 't1',
    canal: 'email',
    prenom_prevu: null,
    postes: ['cashier'],
    permission_overrides: null,
    status: 'pending',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    ...over,
  },
});

describe('renvoi d une invitation: places promises', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.seat.mockResolvedValue(null);
    h.resend.mockResolvedValue({
      invitation: { id: ID, email: 'a@b.co', postes: ['cashier'] },
      token: 't',
    });
  });

  it('invitation EXPIREE: refusee PLAN_LIMIT si le restaurant est plein, sans renvoi', async () => {
    h.existing.mockResolvedValue(
      row({ expires_at: new Date(Date.now() - 86_400_000).toISOString() }),
    );
    h.seat.mockResolvedValue(NextResponse.json({ code: 'PLAN_LIMIT' }, { status: 400 }));
    const res = await call();
    expect(res.status).toBe(400);
    expect(h.seat).toHaveBeenCalledWith(expect.anything(), 't1', ['cashier']);
    expect(h.resend).not.toHaveBeenCalled();
  });

  it('invitation EXPIREE avec place libre: renvoyee', async () => {
    h.existing.mockResolvedValue(
      row({ expires_at: new Date(Date.now() - 86_400_000).toISOString() }),
    );
    const res = await call();
    expect(res.status).toBe(200);
    expect(h.seat).toHaveBeenCalledTimes(1);
    expect(h.resend).toHaveBeenCalledTimes(1);
  });

  it('invitation encore valide: renvoyee sans controle (deja comptee)', async () => {
    h.existing.mockResolvedValue(row({}));
    const res = await call();
    expect(res.status).toBe(200);
    expect(h.seat).not.toHaveBeenCalled();
    expect(h.resend).toHaveBeenCalledTimes(1);
  });
});
