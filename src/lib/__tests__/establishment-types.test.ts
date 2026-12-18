import { describe, it, expect } from 'vitest';
import {
  ONBOARDING_ESTABLISHMENT_TYPES,
  settingsEstablishmentTypes,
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

describe('settingsEstablishmentTypes', () => {
  const historiques = ['retail', 'boutique', 'pharmacy', 'salon'];

  it('propose les types de l onboarding, "autre" en dernier, aucun type historique', () => {
    for (const actuel of [undefined, 'restaurant', 'bakery']) {
      const valeurs = settingsEstablishmentTypes(actuel).map((t) => t.value);
      for (const type of ONBOARDING_ESTABLISHMENT_TYPES) expect(valeurs).toContain(type);
      expect(valeurs).toHaveLength(ONBOARDING_ESTABLISHMENT_TYPES.length);
      expect(valeurs[valeurs.length - 1]).toBe('other');
    }
  });

  it('un etablissement d un type historique garde le sien, et lui seul', () => {
    for (const actuel of historiques) {
      const valeurs = settingsEstablishmentTypes(actuel).map((t) => t.value);
      expect(valeurs.filter((v) => historiques.includes(v))).toEqual([actuel]);
    }
  });
});
