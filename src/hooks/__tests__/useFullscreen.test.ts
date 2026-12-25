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

  it('sans plein ecran natif, Echap sort ; une touche deja prise par un dialogue non', () => {
    document.documentElement.requestFullscreen = undefined as never;
    const { result } = renderHook(() => useFullscreen());
    act(() => result.current.toggleFullscreen());
    const taken = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    taken.preventDefault();
    act(() => void window.dispatchEvent(taken));
    expect(result.current.isFullscreen).toBe(true);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(result.current.isFullscreen).toBe(false);
  });
});
