import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createManagerCodeService } from '../manager-code.service';
import { ServiceError } from '../errors';

const TENANT = '11111111-1111-4111-a111-111111111111';

function client(answer: { data?: unknown; error?: unknown }) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  return { rpc, supabase: { rpc } as unknown as SupabaseClient };
}

describe('createManagerCodeService.requestOverride', () => {
  it('rend l autorisation quand la base accepte, et transmet acte, commande et montant', async () => {
    const { rpc, supabase } = client({ data: { ok: true, autorisation_id: 'aut-1' } });
    const res = await createManagerCodeService(supabase).requestOverride(TENANT, {
      act: 'refund',
      approverId: 'app-1',
      code: '482913',
      orderId: 'ord-1',
      amount: 300,
    });
    expect(res).toEqual({ ok: true, overrideId: 'aut-1' });
    expect(rpc).toHaveBeenCalledWith('demander_autorisation', {
      p_tenant: TENANT,
      p_acte: 'refund',
      p_approbateur: 'app-1',
      p_code: '482913',
      p_order_id: 'ord-1',
      p_coupon_id: null,
      p_montant: 300,
    });
  });

  it.each(['code_faux', 'employe_bloque', 'code_bloque', 'code_absent'] as const)(
    'rend le refus %s sans lever d erreur',
    async (raison) => {
      const { supabase } = client({ data: { ok: false, raison } });
      const res = await createManagerCodeService(supabase).requestOverride(TENANT, {
        act: 'cancel',
        approverId: 'app-1',
        code: '000001',
        orderId: 'ord-1',
      });
      expect(res).toMatchObject({ ok: false, reason: raison });
    },
  );

  it('une raison inconnue retombe sur code_faux (jamais un succes)', async () => {
    const { supabase } = client({ data: { ok: false, raison: 'autre' } });
    const res = await createManagerCodeService(supabase).requestOverride(TENANT, {
      act: 'cancel',
      approverId: 'app-1',
      code: '000001',
      orderId: 'ord-1',
    });
    expect(res.ok).toBe(false);
  });

  it('42501 devient UNAUTHORIZED (droit Non : un code ne l ouvre pas)', async () => {
    const { supabase } = client({ error: { code: '42501', hint: 'acte_non_autorise' } });
    await expect(
      createManagerCodeService(supabase).requestOverride(TENANT, {
        act: 'refund',
        approverId: 'app-1',
        code: '482913',
        orderId: 'ord-1',
        amount: 1,
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

describe('createManagerCodeService.defineMyCode', () => {
  it('un code faible est une erreur de saisie claire', async () => {
    const { supabase } = client({ error: { code: '22023', hint: 'code_faible' } });
    const err = await createManagerCodeService(supabase)
      .defineMyCode(TENANT, '123456')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect((err as ServiceError).code).toBe('VALIDATION');
    expect((err as ServiceError).message).toMatch(/trop simple/);
  });

  it('temoin : un bon code passe', async () => {
    const { rpc, supabase } = client({ data: null });
    await createManagerCodeService(supabase).defineMyCode(TENANT, '482913');
    expect(rpc).toHaveBeenCalledWith('definir_mon_code', { p_tenant: TENANT, p_code: '482913' });
  });
});

describe('createManagerCodeService.consumeCouponOverride', () => {
  it('une autorisation refusee par la base devient UNAUTHORIZED', async () => {
    const { supabase } = client({ error: { code: '42501', hint: 'autorisation_invalide' } });
    await expect(
      createManagerCodeService(supabase).consumeCouponOverride(TENANT, 'aut-1', 'cpn-1'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  // La fonction SQL leve 42501 pour tout refus metier (utilisee, expiree, droit
  // retire). Toute autre erreur (reseau, base) est une panne, pas un refus.
  it.each([
    ['erreur de base', { code: '08006', message: 'panne' }],
    ['erreur reseau sans code', { message: 'fetch failed' }],
  ])('panne (%s): INTERNAL, jamais UNAUTHORIZED', async (_cas, error) => {
    const { supabase } = client({ error });
    await expect(
      createManagerCodeService(supabase).consumeCouponOverride(TENANT, 'aut-1', 'cpn-1'),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('temoin : consomme l acte remise pour CE coupon', async () => {
    const { rpc, supabase } = client({ data: null });
    await createManagerCodeService(supabase).consumeCouponOverride(TENANT, 'aut-1', 'cpn-1');
    expect(rpc).toHaveBeenCalledWith('utiliser_autorisation', {
      p_autorisation: 'aut-1',
      p_acte: 'discount',
      p_tenant: TENANT,
      p_order_id: null,
      p_coupon_id: 'cpn-1',
      p_montant: null,
    });
  });
});
