import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkDineInTable } from '../dine-in-table';
import { signTableToken } from '@/lib/qr/table-token';

vi.mock('server-only', () => ({}));

// Secret de signature de test (32 caracteres au moins), pose pour chaque test.
const TEST_SECRET = 'q'.repeat(40);
beforeEach(() => {
  vi.stubEnv('QR_TABLE_SIGNING_SECRET', TEST_SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function mockSupabase(row: unknown) {
  const calls: Array<[string, unknown[]]> = [];
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq']) {
    chain[m] = vi.fn((...args: unknown[]) => {
      calls.push([m, args]);
      return chain;
    });
  }
  chain.maybeSingle = vi.fn(async () => ({ data: row, error: null }));
  const from = vi.fn(() => chain);
  return { supabase: { from } as unknown as SupabaseClient, calls, from };
}

describe('checkDineInTable (C-009 / C-061)', () => {
  it('needs no table for takeaway, delivery and room service', async () => {
    const { supabase, from } = mockSupabase(null);
    for (const mode of ['takeaway', 'delivery', 'room_service']) {
      expect(await checkDineInTable(supabase, 't1', mode, undefined)).toBeNull();
    }
    expect(from).not.toHaveBeenCalled();
  });

  it('still refuses an invented table on a takeaway order', async () => {
    const { supabase } = mockSupabase(null);
    expect(await checkDineInTable(supabase, 't1', 'takeaway', 'TAB-99')).toBe('UNKNOWN_TABLE');
  });

  it('requires a table to eat in', async () => {
    const { supabase } = mockSupabase(null);
    expect(await checkDineInTable(supabase, 't1', 'dine_in', undefined)).toBe('TABLE_REQUIRED');
    expect(await checkDineInTable(supabase, 't1', 'dine_in', '  ')).toBe('TABLE_REQUIRED');
  });

  it('refuses a table that is not an active table of this restaurant', async () => {
    const { supabase, calls } = mockSupabase(null);
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TAB-99')).toBe('UNKNOWN_TABLE');
    expect(calls).toContainEqual(['eq', ['tenant_id', 't1']]);
    expect(calls).toContainEqual(['eq', ['table_number', 'TAB-99']]);
    expect(calls).toContainEqual(['eq', ['is_active', true]]);
  });

  it('accepts an existing table with the signed token of its QR', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 2 });
    const token = signTableToken({ tenantId: 't1', tableId: 'x', version: 2 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', { token })).toBeNull();
  });
});

describe('checkDineInTable: QR signe (D5)', () => {
  it('QR imprime avant la signature (aucun jeton): code distinct TABLE_TOKEN_MISSING', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', {})).toBe(
      'TABLE_TOKEN_MISSING',
    );
  });

  it('temoin: un jeton present mais faux reste TABLE_TOKEN_INVALID', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(
      await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', { token: 'A'.repeat(22) }),
    ).toBe('TABLE_TOKEN_INVALID');
  });

  it('refuse le jeton d une autre table, d un autre restaurant ou d une ancienne version', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 2 });
    for (const ref of [
      { tenantId: 't1', tableId: 'y', version: 2 },
      { tenantId: 't2', tableId: 'x', version: 2 },
      { tenantId: 't1', tableId: 'x', version: 1 },
    ]) {
      expect(
        await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', {
          token: signTableToken(ref),
        }),
      ).toBe('TABLE_TOKEN_INVALID');
    }
  });

  it('caisse (personnel connecte): aucun jeton exige', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1')).toBeNull();
  });

  it('a emporter SANS table: aucun jeton exige', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'takeaway', undefined, {})).toBeNull();
  });

  it('a emporter AVEC une table: la table doit etre prouvee (sinon la route l ignore)', async () => {
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'takeaway', 'TER-1', {})).toBe(
      'TABLE_TOKEN_MISSING',
    );
    const token = signTableToken({ tenantId: 't1', tableId: 'x', version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'takeaway', 'TER-1', { token })).toBeNull();
  });

  it('sans secret (ou trop court): commande sur place refusee (ferme), meme avec un ancien jeton', async () => {
    const devToken = signTableToken({ tenantId: 't1', tableId: 'x', version: 1 });
    vi.stubEnv('QR_TABLE_SIGNING_SECRET', 'trop-court');
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', { token: devToken })).toBe(
      'TABLE_TOKEN_UNAVAILABLE',
    );
  });

  it('C6: sans secret, meme un QR sans jeton repond TABLE_TOKEN_UNAVAILABLE', async () => {
    vi.stubEnv('QR_TABLE_SIGNING_SECRET', '');
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', {})).toBe(
      'TABLE_TOKEN_UNAVAILABLE',
    );
  });

  it('temoin: un jeton signe avec un AUTRE secret est refuse', async () => {
    const otherToken = signTableToken({ tenantId: 't1', tableId: 'x', version: 1 });
    vi.stubEnv('QR_TABLE_SIGNING_SECRET', 's'.repeat(40));
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', { token: otherToken })).toBe(
      'TABLE_TOKEN_INVALID',
    );
  });

  it('avec le secret: le jeton signe avec lui passe', async () => {
    vi.stubEnv('QR_TABLE_SIGNING_SECRET', 's'.repeat(40));
    const { supabase } = mockSupabase({ id: 'x', qr_version: 1 });
    const token = signTableToken({ tenantId: 't1', tableId: 'x', version: 1 });
    expect(await checkDineInTable(supabase, 't1', 'dine_in', 'TER-1', { token })).toBeNull();
  });
});
