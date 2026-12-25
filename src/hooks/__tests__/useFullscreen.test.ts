// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFullscreen } from '../useFullscreen';

describe('useFullscreen', () => {
  it('bascule meme si le navigateur ne repond jamais a la demande', () => {
    document.documentElement.requestFullscreen = vi.fn(() => new Promise<void>(() => {}));
    const { result } = renderHook(() => useFullscreen());
    act(() => result.current.toggleFullscreen());
    expect(result.current.isFullscreen).toBe(true);
    act(() => result.current.toggleFullscreen());
    expect(result.current.isFullscreen).toBe(false);
  });
});
