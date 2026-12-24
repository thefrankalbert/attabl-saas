// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPhotoReveal } from '../photo-reveal';
import { startRevealMotion } from '../reveal-motion';

// Demande du proprietaire du 2026-12-19 : sur ordinateur, les photos de l'accueil
// se devoilaient de facon saccadee ("trop agressif"). L'effet etait lie au
// defilement : un cran de molette faisait la moitie du devoilement d'un coup.

type IoCallback = (
  entries: Array<{ isIntersecting: boolean; target: Element; boundingClientRect: DOMRect }>,
) => void;
let ioCallback: IoCallback | null = null;
/** Par defaut, sous le bas de l'ecran. */
const rect = (top = window.innerHeight + 50) => ({ top, bottom: top + 300 }) as DOMRect;
let reducedMotion = false;

function page(): { root: HTMLElement; photo: HTMLElement; image: HTMLImageElement } {
  document.body.innerHTML = '<div id="r"><div data-revele><img alt="" /></div></div>';
  const root = document.getElementById('r') as HTMLElement;
  const photo = root.querySelector('[data-revele]') as HTMLElement;
  return { root, photo, image: photo.querySelector('img') as HTMLImageElement };
}

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: !reducedMotion,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IoCallback) {
        ioCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  HTMLElement.prototype.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('devoilement des photos de l accueil', () => {
  it('le defilement ne pilote plus la photo (plus de saut a chaque cran de molette)', () => {
    const { root, photo } = page();
    // Photo a mi-chemin de son entree : l'ancien code y posait un devoilement partiel.
    photo.getBoundingClientRect = () => ({ top: window.innerHeight * 0.8 }) as DOMRect;
    const stop = startRevealMotion(root);
    window.dispatchEvent(new Event('scroll'));
    expect(photo.style.clipPath).toBe('');
    expect(photo.style.opacity).toBe('');
    stop();
  });

  it('deja a l ecran au demarrage (retour arriere, changement de langue) : reste visible, sans rejouer', () => {
    const { root, photo } = page();
    const stop = startPhotoReveal(root);
    ioCallback?.([{ isIntersecting: true, target: photo, boundingClientRect: rect() }]);
    expect(photo.style.opacity).toBe('');
    expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    stop();
  });

  it('cachee hors ecran, puis devoilee dans le temps une fois a l entree a l ecran', () => {
    const { root, photo, image } = page();
    const stop = startPhotoReveal(root);
    ioCallback?.([{ isIntersecting: false, target: photo, boundingClientRect: rect() }]);
    expect(photo.style.opacity).toBe('0');
    expect(image.style.transform).toBe('scale(1.2)');

    ioCallback?.([{ isIntersecting: true, target: photo, boundingClientRect: rect() }]);
    const animate = vi.mocked(HTMLElement.prototype.animate);
    expect(animate.mock.contexts).toEqual([photo, image]);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 1000, fill: 'backwards' });
    expect(animate.mock.calls[1][1]).toMatchObject({ duration: 1400, fill: 'backwards' });
    // Etat final laisse au CSS : plus aucun style en ligne.
    expect(photo.style.opacity).toBe('');
    expect(image.style.transform).toBe('');
    stop();
  });

  it('temoin : une photo encore hors ecran reste cachee, sans animation', () => {
    const { root, photo } = page();
    const stop = startPhotoReveal(root);
    ioCallback?.([{ isIntersecting: false, target: photo, boundingClientRect: rect() }]);
    ioCallback?.([{ isIntersecting: false, target: photo, boundingClientRect: rect() }]);
    expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    expect(photo.style.opacity).toBe('0');
    stop();
    expect(photo.style.opacity).toBe('');
  });

  it('dans le dixieme du bas de l ecran au chargement : deja peinte, elle n est pas cachee', () => {
    const { root, photo } = page();
    const stop = startPhotoReveal(root);
    const boundingClientRect = rect(window.innerHeight * 0.95);
    ioCallback?.([{ isIntersecting: false, target: photo, boundingClientRect }]);
    expect(photo.style.opacity).toBe('');
    expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    stop();
  });

  it('mouvement reduit demande : photo visible tout de suite, rien ne bouge', () => {
    reducedMotion = true;
    const { root, photo } = page();
    const stop = startPhotoReveal(root);
    expect(photo.style.opacity).toBe('');
    expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    stop();
  });
});
