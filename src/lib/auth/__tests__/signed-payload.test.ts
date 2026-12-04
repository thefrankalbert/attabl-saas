import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LEGACY_SIGNATURE_ACCEPTED_UNTIL, signPayload, verifyPayload } from '../signed-payload';

// S9 (audit securite 2026-12-04): cle de signature derivee (HKDF) au lieu de
// la cle service_role brute, avec une transition pour les jetons deja emis.

const ORIGINAL = process.env.SUPABASE_SERVICE_ROLE_KEY;
const KEY = 'cle-service-role-de-test';
const LABEL = 'attabl:test:v1:';

/** Jeton signe comme AVANT le changement: HMAC avec la cle brute. */
function legacyToken(claims: Record<string, unknown>, exp: number): string {
  const encoded = Buffer.from(JSON.stringify({ ...claims, exp })).toString('base64url');
  const sig = createHmac('sha256', KEY).update(`${LABEL}${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

describe('signed-payload: cle derivee', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;
  });
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = ORIGINAL;
  });

  it('un jeton emis se relit', () => {
    expect(verifyPayload(LABEL, signPayload(LABEL, { u: 1 }, 60_000))).toEqual({ u: 1 });
  });

  it('un nouveau jeton N EST PLUS signe avec la cle brute', () => {
    const now = Date.now();
    const token = signPayload(LABEL, { u: 1 }, 60_000, now);
    expect(token).not.toBe(legacyToken({ u: 1 }, now + 60_000));
  });

  it('transition: un ancien jeton (cle brute) reste accepte avant la date limite', () => {
    const now = Date.UTC(2026, 11, 5);
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now)).toEqual({ u: 1 });
  });

  it('transition: un ancien jeton est refuse apres la date limite', () => {
    const now = LEGACY_SIGNATURE_ACCEPTED_UNTIL + 1;
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now)).toBeNull();
  });

  it('temoin: un nouveau jeton reste accepte apres la date limite', () => {
    const now = LEGACY_SIGNATURE_ACCEPTED_UNTIL + 1;
    const token = signPayload(LABEL, { u: 1 }, 60_000, now);
    expect(verifyPayload(LABEL, token, now)).toEqual({ u: 1 });
  });

  it('refuse un jeton signe avec un autre secret, ou d une autre etiquette', () => {
    const token = signPayload(LABEL, { u: 1 }, 60_000);
    expect(verifyPayload('attabl:autre:v1:', token)).toBeNull();
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'autre-cle';
    expect(verifyPayload(LABEL, token)).toBeNull();
  });
});
