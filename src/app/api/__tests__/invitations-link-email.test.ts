import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  ipLimit: vi.fn(),
  dailyPeek: vi.fn(),
  dailyCheck: vi.fn(),
  afterCallbacks: [] as Array<() => Promise<void> | void>,
  validateTokenHash: vi.fn(),
  convert: vi.fn(),
  send: vi.fn(),
  auditLog: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  invitationValidateLimiter: { check: h.validate },
  invitationPublicIpLimiter: { check: h.ipLimit },
  getClientIp: () => '10.0.0.9',
  invitationTenantDailyLimiter: { peek: h.dailyPeek, check: h.dailyCheck },
}));
// `after` ne tourne que dans une requete Next : on garde les rappels pour les
// executer a la main, ce qui prouve aussi qu'ils partent APRES la reponse.
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (callback: () => Promise<void> | void) => {
    h.afterCallbacks.push(callback);
  },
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
  h.ipLimit.mockResolvedValue(ok);
  h.dailyPeek.mockResolvedValue(ok);
  h.dailyCheck.mockResolvedValue(ok);
  h.afterCallbacks.length = 0;
  h.validateTokenHash.mockResolvedValue({ id: 'inv-1', tenant_id: 't-1', canal: 'lien' });
  h.send.mockResolvedValue(true);
});

async function flushAfter(): Promise<void> {
  await Promise.all(h.afterCallbacks.map((callback) => callback()));
}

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
    // F3 : le courriel part APRES la reponse, jamais avant.
    expect(h.send).not.toHaveBeenCalled();
    await flushAfter();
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
    h.ipLimit.mockResolvedValue(ok);
    h.dailyPeek.mockResolvedValue(ok);
    h.dailyCheck.mockResolvedValue(ok);
    h.afterCallbacks.length = 0;
    h.validateTokenHash.mockResolvedValue({ id: 'inv-1', tenant_id: 't-1', canal: 'lien' });
    h.convert.mockResolvedValue({ outcome: 'refused' });
    const refusee = await POST(req(body));
    expect(refusee.status).toBe(200);
    expect(await refusee.json()).toEqual(reussie);
    await flushAfter();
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

  it('plafond quotidien du restaurant epuise : 429 avant toute conversion', async () => {
    h.dailyPeek.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req(body))).status).toBe(429);
    expect(h.convert).not.toHaveBeenCalled();
  });

  it('F3 : le budget n est consomme que par une conversion REUSSIE', async () => {
    // Temoin negatif : conversion refusee -> rien de consomme.
    h.convert.mockResolvedValue({ outcome: 'refused' });
    await POST(req(body));
    await flushAfter();
    expect(h.dailyCheck).not.toHaveBeenCalled();
    // Temoin positif : conversion reussie -> une unite consommee.
    h.convert.mockResolvedValue({
      outcome: 'converted',
      invitation: { id: 'inv-1', postes: ['waiter'] },
      token: NEW_TOKEN,
    });
    await POST(req(body));
    await flushAfter();
    expect(h.dailyCheck).toHaveBeenCalledTimes(1);
    expect(h.dailyCheck).toHaveBeenCalledWith('t-1');
  });

  it('limiteur de validation, cle = EMPREINTE du jeton (M3) : 429', async () => {
    h.validate.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req(body))).status).toBe(429);
    expect(h.validate).toHaveBeenCalledWith(hashInvitationToken(TOKEN));
    expect(h.validate).not.toHaveBeenCalledWith(TOKEN);
  });

  it('borne par adresse IP (M3) : 429 meme quand le compteur du jeton est vierge', async () => {
    h.ipLimit.mockResolvedValue({ ...ok, success: false });
    expect((await POST(req(body))).status).toBe(429);
    expect(h.ipLimit).toHaveBeenCalledWith('10.0.0.9');
    expect(h.convert).not.toHaveBeenCalled();
  });

  it('adresse invalide : 400', async () => {
    expect((await POST(req({ token: TOKEN, email: 'pas-une-adresse' }))).status).toBe(400);
  });
});
