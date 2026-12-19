import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { envoyer } = vi.hoisted(() => ({ envoyer: vi.fn() }));

vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: envoyer };
  },
}));

import { createEmailService } from '../email.service';

// `refused` libere le creneau de l'e-mail pour un envoi au passage suivant.
// Il ne doit valoir vrai que si RIEN n'est parti ET qu'un nouvel essai a du
// sens: 429 (debit), 401/403 (cle). Coupure (statusCode null) et 5xx: l'envoi
// a pu aboutir, liberer ferait partir l'e-mail deux fois. 4xx definitif (422):
// liberer ferait reessayer sans fin.
async function refusPour(statusCode: number | null): Promise<boolean | undefined> {
  envoyer.mockResolvedValueOnce({
    data: null,
    error: { name: 'erreur', message: 'refus', statusCode },
  });
  const svc = createEmailService({ estBloquee: async () => false });
  const r = await svc.sendWelcomeEmail('owner@test.com', { confirmationUrl: 'https://x.test' });
  expect(r.success).toBe(false);
  return r.refused;
}

describe('email: quand le creneau est libere (refused)', () => {
  const avant = process.env.RESEND_API_KEY;
  beforeEach(() => {
    process.env.RESEND_API_KEY = 're_test_cle';
    envoyer.mockReset();
  });
  afterEach(() => {
    if (avant === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = avant;
  });

  it.each([429, 401, 403])('refus %s: rien n est parti, nouvel essai utile', async (code) => {
    expect(await refusPour(code)).toBe(true);
  });

  it.each([null, 500, 503])(
    'coupure ou %s: l envoi a pu aboutir, pas de liberation',
    async (code) => {
      expect(await refusPour(code)).not.toBe(true);
    },
  );

  it('refus definitif 422: pas de liberation (sinon nouvel essai sans fin)', async () => {
    expect(await refusPour(422)).not.toBe(true);
  });

  it('succes: pas de refus', async () => {
    envoyer.mockResolvedValueOnce({ data: { id: 'e1' }, error: null });
    const svc = createEmailService({ estBloquee: async () => false });
    const r = await svc.sendWelcomeEmail('owner@test.com', { confirmationUrl: 'https://x.test' });
    expect(r).toEqual({ success: true });
  });
});
