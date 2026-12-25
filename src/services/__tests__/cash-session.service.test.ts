import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createCashSessionService } from '../cash-session.service';

const TENANT = '11111111-1111-4111-a111-111111111111';

function client(answer: { data?: unknown; error?: unknown }, ownedSession: unknown = null) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) chain[m] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(async () => ({ data: ownedSession, error: null }));
  const from = vi.fn(() => chain);
  return { rpc, from, chain, supabase: { rpc, from } as unknown as SupabaseClient };
}

describe('createCashSessionService.myCash (aveugle, F.8)', () => {
  it('ne rend jamais d attendu ni d ecart, meme si la reponse en contenait', async () => {
    const { supabase } = client({
      data: {
        fond_defaut: 5000,
        session: {
          id: 's-1',
          status: 'open',
          opened_at: '2026-12-04T08:00:00Z',
          opened_by_nom: 'Awa',
          opening_float: 5000,
          compte: false,
          expected_amount: 999,
          variance: -1,
        },
      },
    });
    const view = await createCashSessionService(supabase).myCash(TENANT);
    expect(view.defaultFloat).toBe(5000);
    expect(view.session).toEqual({
      id: 's-1',
      status: 'open',
      openedAt: '2026-12-04T08:00:00Z',
      openedByName: 'Awa',
      openingFloat: 5000,
      counted: false,
    });
    expect(JSON.stringify(view)).not.toMatch(/999|expected|variance/);
  });

  it('ouvreur supprime (opened_by_nom nul) : openedByName nul, pas une chaine vide', async () => {
    const { supabase } = client({
      data: {
        fond_defaut: 0,
        session: {
          id: 's-2',
          status: 'open',
          opened_at: '2026-12-04T08:00:00Z',
          opened_by_nom: null,
          opening_float: 0,
          compte: false,
        },
      },
    });
    const view = await createCashSessionService(supabase).myCash(TENANT);
    expect(view.session?.openedByName).toBeNull();
  });

  it('aucune caisse ouverte : session null', async () => {
    const { supabase } = client({ data: { fond_defaut: 0, session: null } });
    expect((await createCashSessionService(supabase).myCash(TENANT)).session).toBeNull();
  });
});

describe('createCashSessionService : messages des refus de la base', () => {
  it.each([
    ['caisse_deja_ouverte', 'CONFLICT'],
    ['fond_reserve_gerant', 'UNAUTHORIZED'],
    ['deja_comptee', 'CONFLICT'],
    ['montant_requis', 'VALIDATION'],
  ])('%s -> %s', async (hint, code) => {
    const { supabase } = client({ error: { code: '22023', hint } });
    await expect(createCashSessionService(supabase).open(TENANT)).rejects.toMatchObject({ code });
  });

  it('42501 sans indice -> UNAUTHORIZED', async () => {
    const { supabase } = client({ error: { code: '42501' } });
    await expect(
      createCashSessionService(supabase).declareCount(TENANT, 's-1', 100),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('temoin : la cloture rend attendu, compte et ecart (gerant)', async () => {
    const { rpc, chain, supabase } = client(
      { data: { attendu: 6500, compte: 6400, ecart: -100 } },
      { id: 's-1' },
    );
    const res = await createCashSessionService(supabase).close(TENANT, 's-1', undefined, 'RAS');
    expect(chain.eq).toHaveBeenCalledWith('tenant_id', TENANT);
    expect(res).toEqual({ expected: 6500, counted: 6400, variance: -100 });
    expect(rpc).toHaveBeenCalledWith('cloturer_caisse', {
      p_session: 's-1',
      p_montant: null,
      p_note: 'RAS',
    });
  });
});

describe('createCashSessionService : especes hors service (gerant)', () => {
  const since = '2026-12-24T20:00:00Z';

  it('apercu et historique rendent le montant et sa date', async () => {
    const row = { hors_service: 1000, hors_service_depuis: since };
    const preview = await createCashSessionService(
      client({ data: { attendu: 5000, ...row } }, { id: 's-1' }).supabase,
    ).preview(TENANT, 's-1');
    expect(preview).toMatchObject({ expected: 5000, offShiftCash: 1000, offShiftSince: since });
    const [first] = await createCashSessionService(client({ data: [row] }).supabase).listSessions(
      TENANT,
    );
    expect(first).toMatchObject({ offShiftCash: 1000, offShiftSince: since });
  });

  it('base sans la migration 20261229090000 : 0, aucune erreur', async () => {
    const preview = await createCashSessionService(
      client({ data: { attendu: 5000 } }, { id: 's-1' }).supabase,
    ).preview(TENANT, 's-1');
    expect(preview).toMatchObject({ offShiftCash: 0, offShiftSince: null });
    const [first] = await createCashSessionService(client({ data: [{}] }).supabase).listSessions(
      TENANT,
    );
    expect(first).toMatchObject({ offShiftCash: 0, offShiftSince: null });
  });

  it('le caissier ne les recoit jamais, meme si la reponse en contenait', async () => {
    const { supabase } = client({ data: { hors_service: 777, session: null } });
    const view = await createCashSessionService(supabase).myCash(TENANT);
    expect(JSON.stringify(view)).not.toContain('777');
  });
});
