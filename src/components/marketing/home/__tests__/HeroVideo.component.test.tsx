// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { HERO_VIDEO_NARROW, HERO_VIDEO_WIDE, HeroVideo } from '../HeroVideo';

/** La video du hero ne se charge que si l'appareil accepte le mouvement. */

let reducedMotion = false;
let wide = true;

function videoSrc(): string | null {
  return document.querySelector('[data-hero-video]')?.getAttribute('src') ?? null;
}

beforeEach(() => {
  reducedMotion = false;
  wide = true;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion') ? reducedMotion : wide,
    media: query,
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('HeroVideo', () => {
  it('charge la version 1080p sur grand ecran', () => {
    render(<HeroVideo />);
    expect(videoSrc()).toBe(HERO_VIDEO_WIDE);
  });

  it('charge la version 720p sur petit ecran', () => {
    wide = false;
    render(<HeroVideo />);
    expect(videoSrc()).toBe(HERO_VIDEO_NARROW);
  });

  it('ne charge rien en mouvement reduit : la photo reste seule', () => {
    reducedMotion = true;
    render(<HeroVideo />);
    expect(videoSrc()).toBeNull();
  });

  it('reste invisible tant que la lecture n a pas commence', () => {
    render(<HeroVideo />);
    expect(document.querySelector('[data-hero-video]')?.className).toContain('opacity-0');
  });
});
