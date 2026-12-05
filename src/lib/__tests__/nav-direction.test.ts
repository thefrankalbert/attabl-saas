import { describe, it, expect } from 'vitest';
import { createNavDirectionStore, isNavDirection, NAV_DIRECTION_TTL_MS } from '../nav-direction';

describe('createNavDirectionStore', () => {
  it('rend le sens depose une seule fois', () => {
    const s = createNavDirectionStore();
    s.mark('forward', false, 1000);
    expect(s.consume(1100)).toBe('forward');
    expect(s.consume(1200)).toBe('none');
  });

  it('sans geste, aucune animation', () => {
    expect(createNavDirectionStore().consume(0)).toBe('none');
  });

  it('un sens trop ancien ne s applique plus', () => {
    const s = createNavDirectionStore();
    s.mark('forward', false, 0);
    expect(s.consume(NAV_DIRECTION_TTL_MS + 1)).toBe('none');
  });

  it('le popstate qui suit le bouton retour ne remplace pas son sens', () => {
    const s = createNavDirectionStore();
    s.mark('back', true, 1000);
    s.markFromPopstate('none', 1100);
    expect(s.consume(1150)).toBe('back');
  });

  it('un popstate sans geste explicite recent impose son sens', () => {
    const s = createNavDirectionStore();
    s.mark('forward', false, 1000);
    s.markFromPopstate('back', 1100);
    expect(s.consume(1150)).toBe('back');
    s.mark('back', true, 2000);
    s.markFromPopstate('none', 2600);
    expect(s.consume(2650)).toBe('none');
  });

  it('isNavDirection refuse les valeurs inconnues', () => {
    expect(isNavDirection('tab')).toBe(true);
    expect(isNavDirection('up')).toBe(false);
    expect(isNavDirection(null)).toBe(false);
  });
});
