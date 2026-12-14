import { beforeEach, describe, expect, it, vi } from 'vitest';

const result = vi.hoisted(() => ({ value: { data: [] as unknown[], error: null as unknown } }));
const eq = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = (...args: unknown[]) => {
      eq(...args);
      return q;
    };
    q.gt = () => q;
    q.limit = async () => result.value;
    return { from: () => q };
  },
}));

import { refuseIfPaidByOrangeMoney } from '../guard';

describe('refuseIfPaidByOrangeMoney', () => {
  beforeEach(() => eq.mockReset());

  it('refuse (409) quand une periode Orange Money payee court encore', async () => {
    result.value = { data: [{ id: 'p1' }], error: null };
    const res = await refuseIfPaidByOrangeMoney('t1');
    expect(res?.status).toBe(409);
    expect(eq).toHaveBeenCalledWith('tenant_id', 't1');
    expect(eq).toHaveBeenCalledWith('status', 'applied');
  });

  it('laisse passer sans periode payee (temoin negatif)', async () => {
    result.value = { data: [], error: null };
    expect(await refuseIfPaidByOrangeMoney('t1')).toBeNull();
  });

  it('table absente (migration pas encore appliquee): laisse passer', async () => {
    result.value = { data: null as unknown as unknown[], error: { code: '42P01' } };
    expect(await refuseIfPaidByOrangeMoney('t1')).toBeNull();
  });

  it('lecture en echec: refuse (503), jamais de caisse ouverte dans le doute', async () => {
    result.value = { data: null as unknown as unknown[], error: { code: 'XX000' } };
    expect((await refuseIfPaidByOrangeMoney('t1'))?.status).toBe(503);
  });
});
