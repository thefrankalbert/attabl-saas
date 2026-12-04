import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createQrOrderService } from '../qr-order.service';

describe('createQrOrderService (D5)', () => {
  it('validateQrOrder delegue a validate_qr_order avec le tenant de la session', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const service = createQrOrderService({ rpc } as unknown as SupabaseClient);
    await expect(service.validateQrOrder('o-1', 't-1')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('validate_qr_order', {
      p_order_id: 'o-1',
      p_tenant_id: 't-1',
    });
  });

  it('validateQrOrder traduit le refus de droit en UNAUTHORIZED', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '42501', message: 'x' } });
    const service = createQrOrderService({ rpc } as unknown as SupabaseClient);
    await expect(service.validateQrOrder('o-1', 't-1')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('markQrReprinted delegue a marquer_qr_reimprimes avec le tenant de la session', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const service = createQrOrderService({ rpc } as unknown as SupabaseClient);
    await expect(service.markQrReprinted('t-1')).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith('marquer_qr_reimprimes', { p_tenant_id: 't-1' });
  });

  it('markQrReprinted traduit le refus de droit en UNAUTHORIZED (temoin negatif)', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '42501', message: 'x' } });
    const service = createQrOrderService({ rpc } as unknown as SupabaseClient);
    await expect(service.markQrReprinted('t-1')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  function tablesMock(row: unknown, updated: unknown[]) {
    const update = vi.fn();
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(async () => ({ data: row, error: null }));
    const updateChain: Record<string, unknown> = {};
    updateChain.eq = vi.fn(() => updateChain);
    updateChain.select = vi.fn(async () => ({ data: updated, error: null }));
    chain.update = update.mockReturnValue(updateChain);
    return {
      supabase: { from: vi.fn(() => chain) } as unknown as SupabaseClient,
      update,
      updateChain,
    };
  }

  it('rotateTableQr passe a la version suivante, sous condition de la version lue', async () => {
    const { supabase, update, updateChain } = tablesMock({ qr_version: 3 }, [{ qr_version: 4 }]);
    await expect(createQrOrderService(supabase).rotateTableQr('tb-1', 't-1')).resolves.toBe(4);
    expect(update).toHaveBeenCalledWith({ qr_version: 4 });
    expect(updateChain.eq).toHaveBeenCalledWith('tenant_id', 't-1');
    expect(updateChain.eq).toHaveBeenCalledWith('qr_version', 3);
  });

  it('rotateTableQr temoin: renouvellement concurrent -> CONFLICT', async () => {
    const { supabase } = tablesMock({ qr_version: 3 }, []);
    await expect(createQrOrderService(supabase).rotateTableQr('tb-1', 't-1')).rejects.toMatchObject(
      {
        code: 'CONFLICT',
      },
    );
  });

  it('rotateTableQr: table d un autre restaurant -> NOT_FOUND', async () => {
    const { supabase } = tablesMock(null, []);
    await expect(createQrOrderService(supabase).rotateTableQr('tb-1', 't-1')).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );
  });
});
