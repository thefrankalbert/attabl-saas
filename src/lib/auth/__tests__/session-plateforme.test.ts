import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { logger } = vi.hoisted(() => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/logger', () => ({ logger }));

import {
  FENETRE_PLATEFORME_SECONDES,
  FENETRE_SENSIBLE_SECONDES,
  refusPlateforme,
  verifierSessionPlateforme,
} from '../session-plateforme';
import { latestAmrTimestamp } from '../mfa-assurance';
import { claimsAal2, rpcConformes } from './plateforme-fixtures';

const USER = { id: 'u1' };
const NOW = 1_800_000_000;

type Client = Pick<SupabaseClient, 'auth' | 'rpc'>;

function client(claims: unknown, conformes: boolean | 'erreur' | 'leve' = true): Client {
  const reponse = claims
    ? { data: { claims }, error: null }
    : { data: null, error: { message: 'x' } };
  return {
    auth: { getClaims: async () => reponse },
    rpc:
      conformes === 'leve'
        ? async () => {
            throw new Error('reseau');
          }
        : rpcConformes(conformes),
  } as unknown as Client;
}

const verifier = (c: Client, recentWithinSeconds?: number) =>
  verifierSessionPlateforme(c, USER, { recentWithinSeconds, nowSeconds: NOW });

describe('verifierSessionPlateforme - fenetres de preuve', () => {
  it('12 h par defaut: dernier code TOTP juste dedans, admis', async () => {
    const c = client(claimsAal2(FENETRE_PLATEFORME_SECONDES - 1, NOW));
    expect(await verifier(c)).toEqual({ ok: true });
  });

  it('12 h par defaut: dernier code TOTP juste dehors, reverification requise', async () => {
    const c = client(claimsAal2(FENETRE_PLATEFORME_SECONDES + 1, NOW));
    expect(await verifier(c)).toEqual({ ok: false, raison: 'reverification_requise' });
  });

  it('15 min: juste dedans admis, juste dehors refuse (temoin: admis a 12 h)', async () => {
    const dedans = client(claimsAal2(FENETRE_SENSIBLE_SECONDES - 1, NOW));
    expect(await verifier(dedans, FENETRE_SENSIBLE_SECONDES)).toEqual({ ok: true });
    const dehors = client(claimsAal2(FENETRE_SENSIBLE_SECONDES + 1, NOW));
    expect(await verifier(dehors, FENETRE_SENSIBLE_SECONDES)).toEqual({
      ok: false,
      raison: 'reverification_requise',
    });
    expect(await verifier(dehors)).toEqual({ ok: true });
  });

  it('un mot de passe ou un OAuth recent ne rajeunit pas la preuve (seule l entree totp)', async () => {
    const claims = claimsAal2(FENETRE_PLATEFORME_SECONDES + 60, NOW);
    claims.amr.push({ method: 'password', timestamp: NOW - 1 });
    claims.amr.push({ method: 'oauth', timestamp: NOW - 1 });
    expect(await verifier(client(claims))).toEqual({
      ok: false,
      raison: 'reverification_requise',
    });
  });

  it('amr absent ou sans entree totp: reverification requise (jamais admis)', async () => {
    const attendu = { ok: false, raison: 'reverification_requise' };
    expect(await verifier(client({ aal: 'aal2' }))).toEqual(attendu);
    const sansTotp = { aal: 'aal2', amr: [{ method: 'password', timestamp: NOW }] };
    expect(await verifier(client(sansTotp))).toEqual(attendu);
  });
});

describe('verifierSessionPlateforme - niveau et facteurs', () => {
  it('aal1: mfa_requise, sans appeler le SQL', async () => {
    const rpc = vi.fn();
    const c = { ...client({ aal: 'aal1' }), rpc } as unknown as Client;
    expect(await verifier(c)).toEqual({ ok: false, raison: 'mfa_requise' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('jeton illisible ou niveau inconnu: niveau_illisible (echec ferme, pas d invite)', async () => {
    expect(await verifier(client(null))).toEqual({ ok: false, raison: 'niveau_illisible' });
    expect(await verifier(client({ aal: 'aal3' }))).toEqual({
      ok: false,
      raison: 'niveau_illisible',
    });
  });

  it('getClaims qui leve: niveau_illisible', async () => {
    const c = {
      auth: {
        getClaims: async () => {
          throw new Error('boom');
        },
      },
      rpc: rpcConformes(true),
    } as unknown as Client;
    expect(await verifier(c)).toEqual({ ok: false, raison: 'niveau_illisible' });
  });

  it('facteur non approuve: refuse, MEME avec une preuve toute fraiche', async () => {
    const c = client(claimsAal2(1, NOW), false);
    expect(await verifier(c)).toEqual({ ok: false, raison: 'facteur_non_conforme' });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('erreur de l appel SQL: refuse (echec ferme) et journalise', async () => {
    logger.error.mockClear();
    expect(await verifier(client(claimsAal2(1, NOW), 'erreur'))).toEqual({
      ok: false,
      raison: 'facteur_non_conforme',
    });
    expect(logger.error).toHaveBeenCalled();
  });

  it('appel SQL qui leve: refuse', async () => {
    expect(await verifier(client(claimsAal2(1, NOW), 'leve'))).toEqual({
      ok: false,
      raison: 'facteur_non_conforme',
    });
  });

  it('valeur de retour autre que true (null, 1, "true"): refuse', async () => {
    for (const data of [null, 1, 'true']) {
      const c = {
        auth: { getClaims: async () => ({ data: { claims: claimsAal2(1, NOW) }, error: null }) },
        rpc: async () => ({ data, error: null }),
      } as unknown as Client;
      expect(await verifier(c)).toEqual({ ok: false, raison: 'facteur_non_conforme' });
    }
  });
});

describe('refusPlateforme et latestAmrTimestamp', () => {
  it('seule la reverification porte un code, et son message dit quoi faire', async () => {
    const refus = await refusPlateforme('reverification_requise');
    expect(refus.code).toBe('reverification_requise');
    // Hors requete: repli francais clair (en requete, le texte vient du catalogue FR/EN).
    expect(refus.error).toContain('rechargez la page');
    for (const r of ['mfa_requise', 'facteur_non_conforme', 'niveau_illisible'] as const) {
      expect((await refusPlateforme(r)).code).toBeUndefined();
    }
  });

  it('latestAmrTimestamp: filtre par methode, ignore les entrees illisibles', () => {
    const amr = [
      { method: 'totp', timestamp: 10 },
      { method: 'password', timestamp: 50 },
      { method: 'totp', timestamp: 'x' },
      null,
    ];
    expect(latestAmrTimestamp(amr, 'totp')).toBe(10);
    expect(latestAmrTimestamp(amr)).toBe(50);
    expect(latestAmrTimestamp(amr, 'webauthn')).toBeNull();
    expect(latestAmrTimestamp(undefined)).toBeNull();
    expect(latestAmrTimestamp([])).toBeNull();
  });
});
