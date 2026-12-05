import { describe, it, expect } from 'vitest';
import {
  EXPERIENCE_STEPS,
  blocageFromGravite,
  canContinue,
  graviteFromBlocage,
} from '../beta-config';

describe('canContinue', () => {
  it('note : bloque sans note, laisse passer des qu une note est choisie', () => {
    expect(canContinue('note', {})).toBe(false);
    expect(canContinue('note', { noteGlobale: 3 })).toBe(true);
  });

  it('appareil : obligatoire', () => {
    expect(canContinue('appareil', {})).toBe(false);
    expect(canContinue('appareil', { appareil: 'iphone' })).toBe(true);
  });

  it('vous : prenom non vide ET activite', () => {
    expect(canContinue('vous', { prenom: 'Awa' })).toBe(false);
    expect(canContinue('vous', { prenom: '   ', typeCommerce: 'hotel' })).toBe(false);
    expect(canContinue('vous', { prenom: 'Awa', typeCommerce: 'hotel' })).toBe(true);
  });

  it('fonctions, plait et coince sont facultatifs', () => {
    for (const s of ['fonctions', 'plait', 'coince'] as const) {
      expect(canContinue(s, {})).toBe(true);
    }
  });

  it('le parcours compte six ecrans', () => {
    expect(EXPERIENCE_STEPS).toHaveLength(6);
  });
});

describe('blocage <-> gravite', () => {
  it('non correspond a une gravite absente, et inversement', () => {
    expect(graviteFromBlocage('non')).toBeUndefined();
    expect(graviteFromBlocage('genant')).toBe('genant');
    expect(blocageFromGravite(undefined)).toBe('non');
    expect(blocageFromGravite('bloquant')).toBe('bloquant');
  });
});
