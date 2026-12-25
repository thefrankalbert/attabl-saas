// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getTableBill = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/services/order.service', () => ({ createOrderService: () => ({ getTableBill }) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

import { BILL_REFRESH_MS, useTableBill } from '../useTableBill';

type Props = { table: { id: string; table_number: string } | null; tick: number };
const A = { id: 'a', table_number: '1' };
const B = { id: 'b', table_number: '2' };
const bill = (remaining: number) => ({ orders: [], remaining });
const render = (table: Props['table']) =>
  renderHook(({ table, tick }: Props) => useTableBill('t', table, tick), {
    initialProps: { table, tick: 0 },
  });

describe('useTableBill', () => {
  beforeEach(() => {
    getTableBill.mockReset();
  });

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

  it('reponse de la table precedente pendant que la suivante charge : ignoree', async () => {
    let late!: (v: unknown) => void;
    getTableBill
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = render(A);
    rerender({ table: B, tick: 0 });
    await act(async () => late(bill(999)));
    expect(result.current).toMatchObject({ status: 'loading', bill: null });
  });

  it('coupure pendant une lecture : sa reponse ne remet pas de montant', async () => {
    let late!: (v: unknown) => void;
    getTableBill
      .mockResolvedValueOnce(bill(500))
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    const { result, rerender } = render(A);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ table: A, tick: 1 });
    act(() => void window.dispatchEvent(new Event('offline')));
    await act(async () => late(bill(500)));
    expect(result.current).toMatchObject({ status: 'error', bill: null });
  });

  it('telephone verrouille puis rallume : montant efface, puis relu', async () => {
    getTableBill.mockResolvedValueOnce(bill(500)).mockResolvedValueOnce(bill(0));
    const { result } = render(A);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current).toMatchObject({ status: 'loading', bill: null });
    state.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(result.current.bill?.remaining).toBe(0));
    state.mockRestore();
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

  it('relecture en cours : le montant est annonce comme non confirme', async () => {
    let done!: (v: unknown) => void;
    getTableBill
      .mockResolvedValueOnce(bill(500))
      .mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
    const { result, rerender } = render(A);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.refreshing).toBe(false);
    rerender({ table: A, tick: 1 });
    expect(result.current.refreshing).toBe(true);
    await act(async () => done(bill(400)));
    expect(result.current).toMatchObject({ refreshing: false, bill: { remaining: 400 } });
  });

  it('coupure : le montant disparait aussitot, puis se relit au retour', async () => {
    getTableBill.mockResolvedValueOnce(bill(500)).mockResolvedValueOnce(bill(100));
    const { result } = render(A);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(result.current).toMatchObject({ status: 'error', bill: null });
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(result.current.bill?.remaining).toBe(100));
  });

  it('rafale de mouvements : reponses dans le desordre, la plus recente gagne', async () => {
    const answers: ((v: unknown) => void)[] = [];
    getTableBill.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const { result, rerender } = render(A);
    rerender({ table: A, tick: 1 });
    rerender({ table: A, tick: 2 });
    await act(async () => answers[0](bill(1)));
    expect(result.current).toMatchObject({ refreshing: true, bill: { remaining: 1 } });
    await act(async () => answers[2](bill(3)));
    await act(async () => answers[1](bill(2)));
    expect(result.current).toMatchObject({ refreshing: false, bill: { remaining: 3 } });
  });

  it('relit seul tant que le panneau est ouvert, plus apres', async () => {
    vi.useFakeTimers();
    try {
      getTableBill.mockResolvedValue(bill(500));
      const { rerender } = render(A);
      await act(() => vi.advanceTimersByTimeAsync(BILL_REFRESH_MS));
      expect(getTableBill).toHaveBeenCalledTimes(2);
      rerender({ table: null, tick: 0 });
      expect(vi.getTimerCount()).toBe(0);
      await act(() => vi.advanceTimersByTimeAsync(BILL_REFRESH_MS * 3));
      expect(getTableBill).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
