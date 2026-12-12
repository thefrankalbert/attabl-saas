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

  it('avenir et prix : obligatoires, le frein reste facultatif', () => {
    expect(canContinue('avenir', {})).toBe(false);
    expect(canContinue('avenir', { continuer: 'non' })).toBe(true);
    expect(canContinue('prix', {})).toBe(false);
    expect(canContinue('prix', { avisPrix: 'trop_cher' })).toBe(true);
  });

  it('vous : prenom non vide, appareil ET activite', () => {
    expect(canContinue('vous', { prenom: 'Awa', typeCommerce: 'hotel' })).toBe(false);
    expect(canContinue('vous', { prenom: '   ', appareil: 'iphone', typeCommerce: 'hotel' })).toBe(
      false,
    );
    expect(canContinue('vous', { prenom: 'Awa', appareil: 'iphone' })).toBe(false);
    expect(canContinue('vous', { prenom: 'Awa', appareil: 'iphone', typeCommerce: 'hotel' })).toBe(
      true,
    );
  });

  it('fonctions, plait et coince sont facultatifs', () => {
    for (const s of ['fonctions', 'plait', 'coince'] as const) {
      expect(canContinue(s, {})).toBe(true);
    }
  });

  it('le parcours compte sept ecrans', () => {
    expect(EXPERIENCE_STEPS).toHaveLength(7);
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
