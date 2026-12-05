import { describe, expect, it } from 'vitest';
import { dedupeCategoriesByName } from '../dedupe-categories';

describe('dedupeCategoriesByName', () => {
  it('garde la premiere occurrence, sans casse ni accents ni espaces en trop', () => {
    const cats = [
      { id: 'a', name: 'Entrées' },
      { id: 'b', name: 'Plats' },
      { id: 'c', name: '  entrees ' },
      { id: 'd', name: 'PLATS' },
      { id: 'e', name: 'Desserts   maison' },
      { id: 'f', name: 'desserts maison' },
    ];
    expect(dedupeCategoriesByName(cats).map((c) => c.id)).toEqual(['a', 'b', 'e']);
  });

  it('laisse une liste sans doublon intacte', () => {
    const cats = [{ name: 'Boissons' }, { name: 'Grillades' }];
    expect(dedupeCategoriesByName(cats)).toEqual(cats);
  });
});
