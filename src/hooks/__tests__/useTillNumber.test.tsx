// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeTillNumber } from '@/lib/pos/till-number';
import { useTillNumber } from '../useTillNumber';

const dayStart = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/service-day', () => ({ fetchRestaurantDayStart: dayStart }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: new Date('2026-12-31T04:30:00Z') });
  dayStart.mockResolvedValue(new Date('2026-12-30T05:00:00Z'));
});
afterEach(() => vi.useRealTimers());

it('avance a chaque vente, puis repart a 1 a la bascule sans recharger la page', async () => {
  writeTillNumber('t', 12, null, Date.now());
  const { result, unmount } = renderHook(() => useTillNumber('t'));
  await act(async () => {});
  act(() => result.current.advance());
  expect(result.current.tillNumber).toBe(13);
  await act(async () => {
    vi.advanceTimersByTime(30 * 60_000);
  });
  expect(result.current.tillNumber).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('ouverte hors ligne : la bascule deja connue remet a 1, jour apres jour', async () => {
  writeTillNumber('t', 42, Date.parse('2026-12-30T05:00:00Z'), Date.now());
  dayStart.mockRejectedValue(new Error('hors ligne'));
  const { result } = renderHook(() => useTillNumber('t'));
  await act(async () => {});
  expect(result.current.tillNumber).toBe(42);
  for (let day = 0; day < 3; day += 1) {
    await act(async () => {
      vi.advanceTimersByTime(24 * 3_600_000);
    });
    expect(result.current.tillNumber).toBe(1);
    act(() => result.current.advance());
    expect(result.current.tillNumber).toBe(2);
  }
});
