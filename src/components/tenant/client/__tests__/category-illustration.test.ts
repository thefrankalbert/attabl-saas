import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ILLUSTRATION_KEYS,
  getCategoryIllustration,
  illustrationSrc,
  matchIllustration,
} from '../category-illustration';

describe('illustrations de categorie', () => {
  it('a un fichier pour chaque cle de la bibliotheque', () => {
    for (const key of ILLUSTRATION_KEYS) {
      expect(existsSync(`public${illustrationSrc(key)}`)).toBe(true);
    }
  });

  it.each([
    ['Poissons et fruits de mer', 'fish'],
    ['Plats signature', 'rice'],
    ['Boissons fraîches', 'juice'],
    ['Bissap et gingembre', 'juice'],
    ['Jus naturels', 'juice'],
    ['Boissons chaudes', 'coffee'],
    ['Grillades', 'skewers'],
    ['Cafés et thés', 'coffee'],
    ['Vins et cocktails', 'wine'],
    ['Attiéké poisson', 'attieke'],
    ['Pâtes', 'pasta'],
    ['Pâtisseries', 'cake'],
    ['Petit-déjeuner', 'breakfast'],
  ])('devine %s -> %s', (name, key) => {
    expect(matchIllustration(name)).toBe(key);
  });

  it('ne force pas une image sur une categorie inconnue', () => {
    expect(matchIllustration('Divers')).toBeNull();
  });

  it.each(['Boissons', 'Drinks', 'Beverages'])(
    'temoin negatif : %s (generique) ne prend pas le verre a paille du bissap',
    (name) => {
      expect(matchIllustration(name)).toBeNull();
    },
  );

  it('garde la photo du restaurant, sauf si une illustration est choisie', () => {
    const photo = { section: 'Desserts', coverUrl: '/photo.jpg' };
    expect(getCategoryIllustration(photo)).toBeNull();
    expect(getCategoryIllustration({ ...photo, icon: 'art:pizza' })).toBe(illustrationSrc('pizza'));
  });
});
