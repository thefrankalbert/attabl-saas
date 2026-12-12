import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const envoyer = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: envoyer };
  },
}));

import { createEmailService } from '../email.service';

describe('EmailService - domaines reserves', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  const bienvenue = (to: string) => {
    vi.stubEnv('RESEND_API_KEY', 're_cle_factice');
    return createEmailService().sendWelcomeEmail(to, {
      confirmationUrl: 'https://attabl.com/auth/confirm?token_hash=abc&type=signup',
    });
  };

  it("n'envoie rien vers un domaine reserve", async () => {
    const result = await bienvenue('owner+resto@journey.test');

    expect(result).toEqual({ success: false, error: 'ADDRESS_BLOCKED' });
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('envoie vers un vrai domaine', async () => {
    const result = await bienvenue('chef@resto-testeur.com');

    expect(result.success).toBe(true);
    expect(envoyer).toHaveBeenCalledTimes(1);
  });
});
