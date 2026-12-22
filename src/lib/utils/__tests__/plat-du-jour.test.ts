import { describe, expect, it } from 'vitest';
import { choisirPlatDuJour } from '../plat-du-jour';

const cat = new Map([
  ['c-pdj', 'Petit-déjeuner'],
  ['c-bf', 'Breakfast'],
  ['c-grill', 'Grillades'],
]);
const item = (id: string, category_id: string) => ({ id, category_id });

describe('choisirPlatDuJour (defaut 22 du 18/12)', () => {
  const featured = [item('pdj', 'c-pdj'), item('brochettes', 'c-grill')];

  it('le soir, un petit-dejeuner mis en avant cede la place au suivant', () => {
    expect(choisirPlatDuJour(featured, [], cat, 'soir')?.id).toBe('brochettes');
    expect(choisirPlatDuJour(featured, [], cat, 'midi')?.id).toBe('brochettes');
  });

  it('le matin, le petit-dejeuner reste en tete (temoin)', () => {
    expect(choisirPlatDuJour(featured, [], cat, 'matin')?.id).toBe('pdj');
  });

  it('nom anglais reconnu aussi', () => {
    expect(choisirPlatDuJour([item('bf', 'c-bf'), item('g', 'c-grill')], [], cat, 'soir')?.id).toBe(
      'g',
    );
  });

  it('rien que du petit-dejeuner : on garde le premier plutot que rien', () => {
    expect(choisirPlatDuJour([item('pdj', 'c-pdj')], [], cat, 'soir')?.id).toBe('pdj');
  });

  it('le soir, seul le petit-dejeuner est mis en avant : repli sur un plat recent', () => {
    expect(choisirPlatDuJour([item('pdj', 'c-pdj')], [item('r', 'c-grill')], cat, 'soir')?.id).toBe(
      'r',
    );
  });

  it('sans mise en avant, repli sur les plus recents, avec la meme regle', () => {
    expect(
      choisirPlatDuJour([], [item('pdj', 'c-pdj'), item('r', 'c-grill')], cat, 'soir')?.id,
    ).toBe('r');
    expect(choisirPlatDuJour([], [], cat, 'soir')).toBeNull();
  });
});
