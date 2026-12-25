// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const m = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
  single: vi.fn(),
  eq: vi.fn(),
  summary: vi.fn(),
  print: vi.fn(() => true),
}));
vi.mock('next-intl', () => ({
  useTimeZone: () => 'Africa/Niamey',
  useTranslations: () => (key: string) => key,
}));
vi.mock('sonner', () => ({ toast: m.toast }));
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }));
vi.mock('@/lib/printing/receipt', () => ({ printReceipt: m.print }));
vi.mock('@/app/actions/orders', () => ({ actionGetPaymentSummary: m.summary }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => (m.eq(...args), query),
      single: m.single,
    };
    return { from: () => query };
  },
}));

import { useOfferReceipt } from '../useOfferReceipt';

const click = { preventDefault: vi.fn() };
const summary = { due: 0, tenders: [], paymentStatus: 'paid' };
const row = {
  id: 'o1',
  tenant_id: 't1',
  order_number: 'CMD-1',
  status: 'pending',
  payment_status: 'paid',
  total: 5000,
  display_currency: 'XOF',
  order_items: [],
  tenant: { name: 'Chez Awa' },
};
const offer = () => renderHook(() => useOfferReceipt()).result.current('t1', 'o1');

describe('useOfferReceipt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.single.mockResolvedValue({ data: row, error: null });
    m.summary.mockResolvedValue({ summary });
  });

  it('propose le recu, puis l imprime avec le registre et le restaurant', async () => {
    await offer();
    expect(m.eq).toHaveBeenCalledWith('tenant_id', 't1');
    expect(m.print).not.toHaveBeenCalled();
    m.toast.mock.calls[0]?.[1].action.onClick(click);
    expect(m.print).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'o1', payment_status: 'paid' }),
      expect.objectContaining({ name: 'Chez Awa', currency: 'XOF' }),
      summary,
      'Africa/Niamey',
    );
    expect(m.toast.error).not.toHaveBeenCalled();
  });

  it('fenetre bloquee : le caissier le sait', async () => {
    m.print.mockReturnValueOnce(false);
    await offer();
    m.toast.mock.calls[0]?.[1].action.onClick(click);
    expect(m.toast.error).toHaveBeenCalledWith('printWindowBlocked');
    expect(click.preventDefault).toHaveBeenCalled();
  });

  it('deux ventes rapprochees : la reponse lente de la premiere est ignoree', async () => {
    let release: (value: unknown) => void = () => {};
    m.single.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const slow = offer();
    m.single.mockResolvedValueOnce({ data: { ...row, order_number: 'CMD-2' }, error: null });
    await offer();
    release({ data: row, error: null });
    await slow;
    expect(m.toast).toHaveBeenCalledTimes(1);
    expect(m.toast.mock.calls[0]?.[1].description).toBe('#CMD-2');
  });

  it('commande illisible : aucun recu propose', async () => {
    m.single.mockResolvedValue({ data: null, error: { message: 'refus' } });
    await offer();
    expect(m.toast).not.toHaveBeenCalled();
  });

  it('registre illisible : aucun recu propose', async () => {
    m.summary.mockResolvedValue({ error: 'refus' });
    await offer();
    expect(m.toast).not.toHaveBeenCalled();
  });
});
