// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOnResume } from '../useOnResume';

let visibility: DocumentVisibilityState = 'visible';
const online = () => window.dispatchEvent(new Event('online'));
const visibilityChange = () => document.dispatchEvent(new Event('visibilitychange'));

describe('useOnResume', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('online and visible close together give a single call, to the latest callback', () => {
    const first = vi.fn();
    const last = vi.fn();
    const { rerender } = renderHook(({ cb }) => useOnResume(cb), { initialProps: { cb: first } });
    rerender({ cb: last });
    online();
    vi.advanceTimersByTime(100);
    visibilityChange();
    vi.advanceTimersByTime(1000);
    expect(first).not.toHaveBeenCalled();
    expect(last).toHaveBeenCalledTimes(1);
  });

  it('a hidden tab gives no call', () => {
    const cb = vi.fn();
    renderHook(() => useOnResume(cb));
    visibility = 'hidden';
    visibilityChange();
    vi.advanceTimersByTime(1000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('nothing runs after unmount', () => {
    const cb = vi.fn();
    const { unmount } = renderHook(() => useOnResume(cb));
    online();
    unmount();
    visibilityChange();
    online();
    vi.advanceTimersByTime(1000);
    expect(cb).not.toHaveBeenCalled();
  });
});
