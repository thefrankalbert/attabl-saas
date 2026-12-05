import { describe, expect, it } from 'vitest';
import { buildMenuCardPreview } from '../menu-card-preview';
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
