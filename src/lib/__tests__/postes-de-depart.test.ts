import { describe, it, expect } from 'vitest';
import { estEquipeSolo, posteParDefaut, postesDeDepart } from '../postes-de-depart';
import { getSegmentFamily } from '../segment-terms';
import { ONBOARDING_ESTABLISHMENT_TYPES } from '../establishment-types';
import type { StaffPoste } from '@/types/permission.types';

const TOUTES = ['waiter', 'cook', 'cashier', 'bartender', 'chef', 'manager'] as const;

describe('postesDeDepart', () => {
  it.each<[string, '3-7' | '8+', StaffPoste[]]>([
    ['restaurant', '3-7', ['waiter', 'cook', 'cashier']],
    ['restaurant', '8+', [...TOUTES]],
    ['other', '3-7', ['waiter', 'cook', 'cashier']],
    ['other', '8+', [...TOUTES]],
    ['street', '3-7', ['waiter', 'cook']],
    ['street', '8+', ['waiter', 'cook', 'cashier', 'manager']],
    ['cafe', '3-7', ['waiter', 'cook']],
    ['cafe', '8+', ['waiter', 'cook', 'cashier', 'manager']],
    ['bar', '3-7', ['bartender', 'waiter']],
    ['bar', '8+', ['waiter', 'bartender', 'cashier', 'cook', 'chef', 'manager']],
    ['fastfood', '3-7', ['crew']],
    ['fastfood', '8+', ['crew', 'manager']],
    ['bakery', '3-7', ['sales', 'production']],
    ['bakery', '8+', ['sales', 'production', 'manager']],
    ['hotel', '3-7', ['reception', 'waiter', 'cook']],
    ['hotel', '8+', ['reception', 'waiter', 'cook', 'cashier', 'bartender', 'chef', 'manager']],
    ['dark_kitchen', '3-7', ['cook']],
    ['dark_kitchen', '8+', ['cook', 'chef', 'manager']],
  ])('%s, %s : liste exacte et ordre', (type, taille, attendu) => {
    expect(postesDeDepart(type, taille, {})).toEqual(attendu);
  });

  it('temoin negatif : "1-2" ne propose rien, pour les 9 types', () => {
    for (const type of ONBOARDING_ESTABLISHMENT_TYPES) {
      expect(postesDeDepart(type, '1-2', {})).toEqual([]);
    }
  });

  it('temoin negatif : taille non repondue ne propose rien', () => {
    expect(postesDeDepart('restaurant', null, {})).toEqual([]);
    expect(postesDeDepart('restaurant', undefined, {})).toEqual([]);
  });

  it('temoin negatif : type historique, inconnu ou absent ne propose rien', () => {
    expect(postesDeDepart('retail', '8+', {})).toEqual([]);
    expect(postesDeDepart('pizzeria', '3-7', {})).toEqual([]);
    expect(postesDeDepart(null, '3-7', {})).toEqual([]);
  });

  it('temoin negatif : une cle du prototype n est pas un type (constructor, __proto__, toString)', () => {
    for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(postesDeDepart(type, '3-7', {})).toEqual([]);
      expect(postesDeDepart(type, '8+', {})).toEqual([]);
    }
    // temoin positif : un vrai type, dans la meme boucle, rend bien des postes
    expect(postesDeDepart('restaurant', '3-7', {})).toEqual(['waiter', 'cook', 'cashier']);
  });

  it('le proprietaire n est jamais propose', () => {
    for (const type of ONBOARDING_ESTABLISHMENT_TYPES) {
      for (const taille of ['1-2', '3-7', '8+'] as const) {
        expect(postesDeDepart(type, taille, {})).not.toContain('owner');
      }
    }
  });

  it('hotel sans restaurant : reception seule en 3-7, reception et gerant en 8+', () => {
    expect(postesDeDepart('hotel', '3-7', { hasRestaurant: false })).toEqual(['reception']);
    expect(postesDeDepart('hotel', '8+', { hasRestaurant: false })).toEqual([
      'reception',
      'manager',
    ]);
  });

  it('temoin : hotel avec restaurant, ou non repondu, garde la ligne complete', () => {
    expect(postesDeDepart('hotel', '3-7', { hasRestaurant: true })).toEqual([
      'reception',
      'waiter',
      'cook',
    ]);
    expect(postesDeDepart('hotel', '3-7', {})).toEqual(['reception', 'waiter', 'cook']);
  });

  it('rend une copie : la table n est pas modifiable depuis l appelant', () => {
    const a = postesDeDepart('restaurant', '3-7', {});
    a.push('manager');
    expect(postesDeDepart('restaurant', '3-7', {})).toEqual(['waiter', 'cook', 'cashier']);
  });
});

describe('estEquipeSolo', () => {
  it('"1-2" gere seul', () => expect(estEquipeSolo('1-2')).toBe(true));
  it('temoin negatif : "3-7", "8+", null et undefined non', () => {
    expect(estEquipeSolo('3-7')).toBe(false);
    expect(estEquipeSolo('8+')).toBe(false);
    expect(estEquipeSolo(null)).toBe(false);
    expect(estEquipeSolo(undefined)).toBe(false);
  });
});

describe('posteParDefaut', () => {
  it('le premier poste suggere que l acteur peut donner (ordre des suggestions)', () => {
    expect(posteParDefaut(['cook', 'chef'], ['chef', 'cook'])).toEqual(['cook']);
  });

  it('saute un poste suggere non donnable', () => {
    expect(posteParDefaut(['manager', 'cook'], ['cook', 'waiter'])).toEqual(['cook']);
  });

  it('aucune suggestion donnable : le serveur s il est donnable', () => {
    expect(posteParDefaut([], ['cook', 'waiter'])).toEqual(['waiter']);
    expect(posteParDefaut(['manager'], ['cook', 'waiter'])).toEqual(['waiter']);
  });

  it('sinon le premier poste donnable', () => {
    expect(posteParDefaut([], ['cook', 'chef'])).toEqual(['cook']);
  });

  it('rien de donnable : aucun poste', () => {
    expect(posteParDefaut(['cook'], [])).toEqual([]);
  });
});

describe('segment-terms : nouveaux types (lot 4 B)', () => {
  it.each(['street', 'bakery', 'dark_kitchen'])('%s est de la famille food', (type) => {
    expect(getSegmentFamily(type)).toBe('food');
  });

  it('temoin negatif : salon reste services', () => {
    expect(getSegmentFamily('salon')).toBe('services');
  });
});
