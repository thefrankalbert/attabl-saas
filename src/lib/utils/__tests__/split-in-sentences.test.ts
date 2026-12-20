import { describe, expect, it } from 'vitest';
import { splitInSentences } from '../split-in-sentences';

describe('splitInSentences', () => {
  it('coupe aux fins de phrase, pas aux deux-points, sans rien perdre', () => {
    const text = 'De 12h a 15h : le plat du jour. Demandez au serveur.';
    expect(splitInSentences(text)).toEqual([
      'De 12h a 15h : le plat du jour.',
      'Demandez au serveur.',
    ]);
  });

  it('ne coupe ni une heure ni un prix, et rend rien pour un texte vide', () => {
    expect(splitInSentences('A 12:30, 6.500 FCFA')).toEqual(['A 12:30, 6.500 FCFA']);
    expect(splitInSentences('')).toEqual([]);
  });
});
