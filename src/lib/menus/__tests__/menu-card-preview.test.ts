import { describe, expect, it } from 'vitest';
import { buildMenuCardCounts, buildMenuCardPreview } from '../menu-card-preview';
import type { Menu } from '@/types/admin.types';

const child = (name: string, display_order: number) => ({ name, display_order }) as Menu;

describe('buildMenuCardPreview', () => {
  it('retourne un apercu vide sans sous-carte', () => {
    expect(buildMenuCardPreview({})).toEqual({ names: [], hidden: 0, total: 0 });
    expect(buildMenuCardPreview({ children: [] }).total).toBe(0);
  });

  it('trie par ordre d affichage et limite a max', () => {
    const p = buildMenuCardPreview({
      children: [child('C', 3), child('A', 1), child('D', 4), child('B', 2)],
    });
    expect(p.names).toEqual(['A', 'B', 'C']);
    expect(p.hidden).toBe(1);
    expect(p.total).toBe(4);
  });

  it('ne modifie pas la liste d origine', () => {
    const children = [child('B', 2), child('A', 1)];
    buildMenuCardPreview({ children });
    expect(children[0].name).toBe('B');
  });
});

describe('buildMenuCardCounts', () => {
  it('compte categories et plats sur l agregat embarque', () => {
    const counts = buildMenuCardCounts({
      category_stats: [
        { menu_items: [{ count: 3 }] },
        { menu_items: [{ count: 0 }] },
        { menu_items: [] },
      ],
    });
    expect(counts).toEqual({ categories: 3, dishes: 3 });
  });
  it('temoin negatif: sans agregat, tout vaut zero', () => {
    expect(buildMenuCardCounts({})).toEqual({ categories: 0, dishes: 0 });
  });
});
