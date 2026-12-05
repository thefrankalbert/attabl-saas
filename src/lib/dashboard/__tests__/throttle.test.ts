import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { throttleLeadingTrailing } from '../throttle';

describe('throttleLeadingTrailing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('le premier appel part tout de suite', () => {
    const action = vi.fn();
    throttleLeadingTrailing(action, 15_000).call();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('une rafale continue ne repousse pas l execution: au plus un appel toutes les 15 s', () => {
    const action = vi.fn();
    const t = throttleLeadingTrailing(action, 15_000);
    // Un evenement par seconde pendant 40 s.
    for (let s = 0; s < 40; s++) {
      t.call();
      vi.advanceTimersByTime(1000);
    }
    vi.advanceTimersByTime(15_000);
    // t = 0 (tete), 15 s, 30 s (fins de fenetre), puis 45 s: 4 appels, jamais 40.
    expect(action.mock.calls.length).toBeLessThanOrEqual(4);
    expect(action.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('les appels dans la fenetre ne programment qu un appel final', () => {
    const action = vi.fn();
    const t = throttleLeadingTrailing(action, 15_000);
    t.call();
    t.call();
    t.call();
    expect(action).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_000);
    expect(action).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('cancel annule l appel en attente', () => {
    const action = vi.fn();
    const t = throttleLeadingTrailing(action, 15_000);
    t.call();
    t.call();
    t.cancel();
    vi.advanceTimersByTime(60_000);
    expect(action).toHaveBeenCalledTimes(1);
  });
});
