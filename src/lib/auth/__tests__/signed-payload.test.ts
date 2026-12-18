import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LEGACY_SIGNATURE_ACCEPTED_UNTIL,
  SHORT_LEGACY_SIGNATURE_ACCEPTED_UNTIL,
  signPayload,
  verifyPayload,
} from '../signed-payload';

// S9 (audit securite 2026-12-04): cle de signature derivee (HKDF) au lieu de
// la cle service_role brute, avec une transition pour les jetons deja emis.

const ORIGINAL = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Cle tiree au hasard a chaque execution: aucune cle ecrite en dur.
const KEY = randomBytes(32).toString('hex');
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

  it('transition courte (defaut): un ancien jeton reste accepte avant la date courte', () => {
    const now = Date.UTC(2026, 11, 5);
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now)).toEqual({ u: 1 });
  });

  it('C5: lien d adresse ou marqueur (defaut): ancien jeton refuse apres la date courte', () => {
    const now = SHORT_LEGACY_SIGNATURE_ACCEPTED_UNTIL + 1;
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now)).toBeNull();
  });

  it('C5 temoin: le cookie d appareil (fenetre longue) accepte encore ce meme ancien jeton', () => {
    const now = SHORT_LEGACY_SIGNATURE_ACCEPTED_UNTIL + 1;
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now, LEGACY_SIGNATURE_ACCEPTED_UNTIL)).toEqual({ u: 1 });
  });

  it('transition longue: un ancien jeton est refuse apres la date limite', () => {
    const now = LEGACY_SIGNATURE_ACCEPTED_UNTIL + 1;
    const token = legacyToken({ u: 1 }, now + 60_000);
    expect(verifyPayload(LABEL, token, now, LEGACY_SIGNATURE_ACCEPTED_UNTIL)).toBeNull();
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

  it("la fenetre de l'ancienne signature est courte: refusee des le 2027-01-14, acceptee en 2026-12", () => {
    expect(LEGACY_SIGNATURE_ACCEPTED_UNTIL).toBeLessThanOrEqual(Date.UTC(2027, 0, 13));
    const token = legacyToken({ u: 1 }, Date.UTC(2028, 0, 1));
    expect(
      verifyPayload(LABEL, token, Date.UTC(2026, 11, 20), LEGACY_SIGNATURE_ACCEPTED_UNTIL),
    ).toEqual({ u: 1 });
    expect(
      verifyPayload(LABEL, token, Date.UTC(2027, 0, 14), LEGACY_SIGNATURE_ACCEPTED_UNTIL),
    ).toBeNull();
  });
});
