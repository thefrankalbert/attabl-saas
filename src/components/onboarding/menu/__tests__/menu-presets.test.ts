import { describe, expect, it } from 'vitest';

import en from '@/messages/en-US.json';
import fr from '@/messages/fr-FR.json';

import type { CategorySuggestionKey } from '../category-suggestions';
import { KINDS, kindOf } from '../menu-presets';

const labels: { key: CategorySuggestionKey; name: string }[] = [
  { key: 'beers', name: 'Bières' },
  { key: 'starters', name: 'Entrées' },
];

describe('menu-presets', () => {
  it('reconnait une rubrique suggeree, accents ignores', () => {
    expect(kindOf('Bieres', labels).key).toBe('beers');
  });

  it('retombe sur generic pour un nom inconnu (temoin negatif)', () => {
    const k = kindOf('xyz', labels);
    expect(k.key).toBe('generic');
    expect(k.examples).toHaveLength(0);
  });

  it('chaque exemple et chaque genre a un texte fr et en', () => {
    for (const [kind, def] of Object.entries(KINDS)) {
      for (const lang of [fr, en]) {
        const ob = lang.onboarding as unknown as {
          menuKinds: Record<string, string>;
          menuExamples: Record<string, string>;
        };
        expect(ob.menuKinds[kind], kind).toBeTruthy();
        for (const ex of def.examples) expect(ob.menuExamples[ex.key], ex.key).toBeTruthy();
      }
    }
  });
});
