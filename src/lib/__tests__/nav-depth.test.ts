import { describe, it, expect } from 'vitest';
import { layerEntryState, parseDepth, parseLayer, resolveDepth, withDepth } from '../nav-depth';

describe('parseDepth', () => {
  it('lit un entier >= 0', () => {
    expect(parseDepth({ __appDepth: 0 })).toBe(0);
    expect(parseDepth({ __appDepth: 3 })).toBe(3);
  });

  it('rejette tout le reste', () => {
    for (const bad of [null, undefined, 'x', 4, {}, { __appDepth: -1 }, { __appDepth: 1.5 }]) {
      expect(parseDepth(bad)).toBeNull();
    }
    expect(parseDepth({ __appDepth: '2' })).toBeNull();
    expect(parseDepth({ __appDepth: Infinity })).toBeNull();
    expect(parseDepth({ __appDepth: 2_000_000 })).toBeNull();
  });
});

describe('parseLayer', () => {
  it('accepte seulement un entier positif', () => {
    expect(parseLayer({ __layer: 2 })).toBe(2);
    for (const bad of [{ __layer: 0 }, { __layer: -1 }, { __layer: 1.2 }, { __layer: '1' }]) {
      expect(parseLayer(bad)).toBe(0);
    }
    expect(parseLayer(null)).toBe(0);
    expect(parseLayer({ __layer: NaN })).toBe(0);
  });
});

describe('withDepth / layerEntryState', () => {
  it('conserve les cles de Next', () => {
    expect(withDepth({ __NA: true }, 2)).toEqual({ __NA: true, __appDepth: 2 });
    expect(withDepth(null, 0)).toEqual({ __appDepth: 0 });
  });

  it("l'entree d'une couche a une profondeur de plus que son ecran", () => {
    expect(layerEntryState({ __NA: true, __appDepth: 2 }, 1)).toEqual({
      __NA: true,
      __appDepth: 3,
      __layer: 1,
    });
    expect(parseDepth(layerEntryState(null, 1))).toBe(1);
  });
});

describe('resolveDepth', () => {
  const at = (key: string, depth: number) => ({ key, depth });

  it('ouverture directe: profondeur 0', () => {
    expect(resolveDepth({ entry: null, previous: null, key: '/cart', replaced: null })).toBe(0);
  });

  it('entree deja marquee (traversee, rechargement): gardee telle quelle', () => {
    expect(resolveDepth({ entry: 4, previous: at('/a', 1), key: '/b', replaced: null })).toBe(4);
  });

  it('traversee vers une entree sans profondeur (apres router.refresh): 0, jamais precedent + 1', () => {
    expect(
      resolveDepth({
        entry: null,
        previous: { key: '/cart', depth: 1 },
        key: '/menu',
        replaced: null,
        traversal: true,
      }),
    ).toBe(0);
    expect(
      resolveDepth({ entry: 2, previous: null, key: '/menu', replaced: null, traversal: true }),
    ).toBe(2);
  });

  it('nouvel ecran empile: +1', () => {
    expect(
      resolveDepth({ entry: null, previous: at('/menu', 0), key: '/cart', replaced: null }),
    ).toBe(1);
  });

  it('router.replace: herite de la profondeur remplacee (ouverture directe puis repli)', () => {
    expect(resolveDepth({ entry: null, previous: at('/cart', 0), key: '/menu', replaced: 0 })).toBe(
      0,
    );
  });

  it("repli depuis une couche: l'entree remplacee valait ecran + 1", () => {
    expect(resolveDepth({ entry: null, previous: at('/menu', 0), key: '/scan', replaced: 1 })).toBe(
      1,
    );
  });

  it('meme URL sans marque (rafraichissement): pas de changement', () => {
    expect(
      resolveDepth({
        entry: null,
        previous: at('/menu?table=3', 2),
        key: '/menu?table=3',
        replaced: null,
      }),
    ).toBe(2);
  });

  it('changement de ?table= empile comme un ecran', () => {
    expect(
      resolveDepth({
        entry: null,
        previous: at('/menu?table=3', 0),
        key: '/menu?table=4',
        replaced: null,
      }),
    ).toBe(1);
  });
});
