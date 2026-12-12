import { describe, it, expect } from 'vitest';
import { nettoyerVisite } from '../Audience';

const visite = (url: string) => nettoyerVisite({ type: 'pageview', url })?.url ?? null;

describe('nettoyerVisite', () => {
  it('retire les jetons et garde la provenance de campagne', () => {
    expect(visite('https://attabl.com/beta/retours?code=secret&utm_source=wa#t=abc')).toBe(
      'https://attabl.com/beta/retours?utm_source=wa',
    );
  });

  it.each([
    'https://lepicurien.attabl.com/cart',
    'https://attabl.com/admin/platform',
    'https://attabl.com/auth/confirm?token_hash=x',
    'https://attabl.com/sites/x/admin',
  ])('ne mesure pas %s', (url) => {
    expect(visite(url)).toBeNull();
  });
});
