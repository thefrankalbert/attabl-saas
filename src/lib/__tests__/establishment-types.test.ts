import { describe, it, expect } from 'vitest';
import {
  ONBOARDING_ESTABLISHMENT_TYPES,
  SETTINGS_ESTABLISHMENT_TYPES,
  establishmentTypeLabelKey,
} from '../establishment-types';

describe('establishmentTypeLabelKey', () => {
  it('rend la cle de chaque type de la liste', () => {
    for (const type of ONBOARDING_ESTABLISHMENT_TYPES) {
      expect(establishmentTypeLabelKey(type)).toMatch(/^type[A-Z]/);
    }
  });

  it('temoin negatif : une cle du prototype ou un type inconnu ne rend rien', () => {
    for (const type of ['constructor', '__proto__', 'toString', 'pizzeria', '', null, undefined]) {
      expect(establishmentTypeLabelKey(type)).toBeUndefined();
    }
  });
});

describe('SETTINGS_ESTABLISHMENT_TYPES', () => {
  it('contient tous les types de l onboarding et les 4 types historiques, "autre" en dernier', () => {
    const valeurs = SETTINGS_ESTABLISHMENT_TYPES.map((t) => t.value);
    for (const type of ONBOARDING_ESTABLISHMENT_TYPES) expect(valeurs).toContain(type);
    for (const type of ['retail', 'boutique', 'pharmacy', 'salon']) expect(valeurs).toContain(type);
    expect(valeurs).toHaveLength(13);
    expect(valeurs[valeurs.length - 1]).toBe('other');
    expect(new Set(valeurs).size).toBe(valeurs.length);
  });
});
