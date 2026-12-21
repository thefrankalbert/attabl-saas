import { describe, expect, it } from 'vitest';
import { storefrontHref } from '@/lib/storefront-href';

describe('storefrontHref', () => {
  it('est court sur l hote du restaurant', () => {
    expect(storefrontHref('chez-awa', '', '/')).toBe('/');
    expect(storefrontHref('chez-awa', '/menu?table=4', '/cart')).toBe('/menu?table=4');
  });

  it('garde /sites/<slug> sur le domaine principal', () => {
    expect(storefrontHref('chez-awa', '', '/sites/chez-awa')).toBe('/sites/chez-awa');
    expect(storefrontHref('chez-awa', '/cart', '/sites/chez-awa/menu')).toBe(
      '/sites/chez-awa/cart',
    );
  });

  it('ne confond pas un slug qui commence pareil', () => {
    expect(storefrontHref('chez', '/menu', '/sites/chez-awa')).toBe('/menu');
  });

  it('sans slug, jamais de /sites// ni de decision tiree de l adresse', () => {
    expect(storefrontHref('', '/menu', '/sites/radisson/menu')).toBe('/menu');
    expect(storefrontHref('', '', '/sites/radisson')).toBe('/');
  });
});
