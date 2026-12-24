// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getTableBill = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/services/order.service', () => ({ createOrderService: () => ({ getTableBill }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { useTableBill } from '../useTableBill';

type Props = { table: { id: string; table_number: string } | null; tick: number };
const A = { id: 'a', table_number: '1' };
const B = { id: 'b', table_number: '2' };
const bill = (remaining: number) => ({ orders: [], remaining });
const render = (table: Props['table']) =>
  renderHook(({ table, tick }: Props) => useTableBill('t', table, tick), {
    initialProps: { table, tick: 0 },
  });

describe('useTableBill', () => {
  beforeEach(() => getTableBill.mockReset());

  it('echec apres un montant affiche : erreur, l ancien montant disparait', async () => {
    getTableBill.mockResolvedValueOnce(bill(500)).mockRejectedValueOnce(new Error('coupure'));
    const { result, rerender } = render(A);
    await waitFor(() => expect(result.current.bill?.remaining).toBe(500));
    rerender({ table: A, tick: 1 });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.bill).toBeNull();
    getTableBill.mockResolvedValueOnce(bill(300));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.bill?.remaining).toBe(300));
  });

  it('reponse tardive de la table precedente : ignoree', async () => {
    let late!: (v: unknown) => void;
    getTableBill
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockResolvedValueOnce(bill(200));
    const { result, rerender } = render(A);
    rerender({ table: B, tick: 0 });
    await waitFor(() => expect(result.current.bill?.remaining).toBe(200));
    await act(async () => late(bill(999)));
    expect(result.current.bill?.remaining).toBe(200);
  });

  it('panneau ferme puis rouvert : relit au lieu de montrer l ancien montant', async () => {
    getTableBill.mockResolvedValueOnce(bill(500));
    const { result, rerender } = render(A);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ table: null, tick: 0 });
    getTableBill.mockReturnValueOnce(new Promise(() => {}));
    rerender({ table: A, tick: 0 });
    expect(result.current).toMatchObject({ status: 'loading', bill: null });
  });
});
