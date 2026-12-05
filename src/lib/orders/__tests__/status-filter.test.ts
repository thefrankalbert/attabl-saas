import { describe, expect, it } from 'vitest';
import {
  isActiveSelection,
  matchesStatuses,
  mergeSearchParams,
  parseStatusParam,
  sanitizeStoredStatuses,
  serializeStatusParam,
} from '../status-filter';

describe('parseStatusParam', () => {
  it('lit le raccourci active comme trois statuts', () => {
    expect(parseStatusParam('active')).toEqual(['pending', 'preparing', 'ready']);
  });

  it("lit une liste, dans l'ordre d'affichage et sans doublon", () => {
    expect(parseStatusParam('ready,pending,pending')).toEqual(['pending', 'ready']);
  });

  it('ignore les valeurs inconnues (liste blanche)', () => {
    expect(parseStatusParam('pending,<script>,cancelled')).toEqual(['pending']);
  });

  it('renvoie null sans statut valide ou sans parametre', () => {
    expect(parseStatusParam('nope')).toBeNull();
    expect(parseStatusParam('')).toBeNull();
    expect(parseStatusParam(null)).toBeNull();
    expect(parseStatusParam(undefined)).toBeNull();
  });
});

describe('serializeStatusParam', () => {
  it('retire le parametre quand le filtre est vide', () => {
    expect(serializeStatusParam([])).toBeUndefined();
  });

  it('ecrit active pour les trois statuts en cours', () => {
    expect(serializeStatusParam(['pending', 'preparing', 'ready'])).toBe('active');
  });

  it('ecrit une liste sinon, et reboucle avec parse', () => {
    const value = serializeStatusParam(['preparing', 'delivered']);
    expect(value).toBe('preparing,delivered');
    expect(parseStatusParam(value)).toEqual(['preparing', 'delivered']);
  });
});

describe('isActiveSelection', () => {
  it('vrai seulement pour exactement les trois statuts en cours', () => {
    expect(isActiveSelection(['ready', 'pending', 'preparing'])).toBe(true);
    expect(isActiveSelection(['pending', 'preparing'])).toBe(false);
    expect(isActiveSelection(['pending', 'preparing', 'ready', 'delivered'])).toBe(false);
  });
});

describe('sanitizeStoredStatuses', () => {
  it("ramene l'ancienne valeur chaine au filtre vide", () => {
    expect(sanitizeStoredStatuses('active')).toEqual([]);
    expect(sanitizeStoredStatuses('all')).toEqual([]);
    expect(sanitizeStoredStatuses(null)).toEqual([]);
  });

  it("garde seulement les statuts connus d'un tableau", () => {
    expect(sanitizeStoredStatuses(['ready', 'x', 42])).toEqual(['ready']);
  });
});

describe('matchesStatuses', () => {
  it('filtre vide = tout, sinon appartenance', () => {
    expect(matchesStatuses('cancelled', [])).toBe(true);
    expect(matchesStatuses('ready', ['ready'])).toBe(true);
    expect(matchesStatuses('pending', ['ready'])).toBe(false);
  });
});

describe('mergeSearchParams', () => {
  it('garde les autres parametres quand le filtre change', () => {
    expect(mergeSearchParams('page=3&pageSize=20', { status: 'active', page: undefined })).toBe(
      'pageSize=20&status=active',
    );
  });

  it('garde le filtre quand la page change', () => {
    expect(mergeSearchParams('status=ready', { page: '2' })).toBe('status=ready&page=2');
  });

  it('retire une cle avec undefined', () => {
    expect(mergeSearchParams('status=ready', { status: undefined })).toBe('');
  });
});
