import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ACTIVATION_TOKEN_TTL_MS,
  isActivationPending,
  signActivationToken,
  verifyActivationToken,
} from '../activation-token';
import { signPayload } from '../signed-payload';
import { signEmailChangeToken } from '../email-change-token';

const ORIGINAL = process.env.SUPABASE_SERVICE_ROLE_KEY;
const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret-key';
});
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = ORIGINAL;
});

describe('jeton d activation (7 jours)', () => {
  it('rend le compte et le nonce tant qu il est valable', () => {
    const token = signActivationToken('u-1', 'n-1', NOW);
    expect(verifyActivationToken(token, NOW + ACTIVATION_TOKEN_TTL_MS)).toEqual({
      userId: 'u-1',
      nonce: 'n-1',
    });
  });

  it('expire a 7 jours + 1 s', () => {
    const token = signActivationToken('u-1', 'n-1', NOW);
    expect(verifyActivationToken(token, NOW + ACTIVATION_TOKEN_TTL_MS + 1000)).toBeNull();
  });

  it('refuse une signature alteree', () => {
    const [payload, sig] = signActivationToken('u-1', 'n-1', NOW).split('.');
    const forged = Buffer.from(
      JSON.stringify({ userId: 'u-2', nonce: 'n-1', exp: NOW + 1e9 }),
    ).toString('base64url');
    expect(verifyActivationToken(`${forged}.${sig}`, NOW)).toBeNull();
    expect(verifyActivationToken(`${payload}.${sig.slice(0, -2)}xx`, NOW)).toBeNull();
  });

  it('un jeton d un autre usage ne vaut rien (etiquettes distinctes)', () => {
    // Jeton signe sous une autre etiquette pris pour un lien d'activation.
    const autre = signPayload('attabl:autre-usage:v1:', { userId: 'u-1', nonce: 'n' }, 60_000, NOW);
    expect(verifyActivationToken(autre, NOW)).toBeNull();
    // Lien de changement d'adresse, avec un userId et un nonce bien formes.
    const emailChange = signEmailChangeToken(
      {
        userId: 'u-1',
        fromEmail: 'a@b.test',
        toEmail: 'c@d.test',
        tenantId: 't-1',
        requesterId: 'u-1',
        nonce: 'n',
        step: 'current',
      },
      NOW,
    );
    expect(verifyActivationToken(emailChange, NOW)).toBeNull();
  });
});

describe('isActivationPending (R3)', () => {
  it('seulement nonce pose ET adresse non confirmee', () => {
    expect(
      isActivationPending({ email_confirmed_at: null, app_metadata: { activation_nonce: 'n' } }),
    ).toBe(true);
    // Temoins: inscrit ordinaire non confirme, et compte deja active.
    expect(isActivationPending({ email_confirmed_at: null, app_metadata: {} })).toBe(false);
    expect(
      isActivationPending({
        email_confirmed_at: '2026-12-14',
        app_metadata: { activation_nonce: 'n' },
      }),
    ).toBe(false);
  });
});
