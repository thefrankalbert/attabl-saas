import { describe, it, expect } from 'vitest';
import { dashboardCounter, moneyReadLevel, type MoneyReadLevel } from '../money-read-level';
import { type MemberRights, getEffectiveLevels, NO_LEVELS } from '@/lib/permissions';
import { POSTE_CODES, type Poste } from '@/types/permission.types';

const level = (poste: Poste): MoneyReadLevel =>
  moneyReadLevel(getEffectiveLevels({ postes: [poste] }));

const EXPECTED: Record<Poste, MoneyReadLevel> = {
  owner: 'L1',
  manager: 'L1',
  cashier: 'L1c',
  reception: 'L1c',
  sales: 'L1c',
  bartender: 'L1c',
  crew: 'L1c',
  waiter: 'L2',
  chef: 'L3',
  cook: 'L3',
  production: 'L3',
};

describe('moneyReadLevel - un niveau par poste, droits par defaut', () => {
  it('la table couvre les 11 postes', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...POSTE_CODES].sort());
  });

  it.each([...POSTE_CODES])('poste %s', (poste) => {
    expect(level(poste)).toBe(EXPECTED[poste]);
  });

  it('aucun poste (aucun droit) : L4', () => {
    expect(moneyReadLevel(getEffectiveLevels({ postes: [] }))).toBe('L4');
    expect(moneyReadLevel(NO_LEVELS)).toBe('L4');
  });
});

describe('moneyReadLevel - droits exiges en entier et reglages par personne', () => {
  it('orders.pay au niveau borne ne donne pas L1c', () => {
    const limited = moneyReadLevel({ ...NO_LEVELS, 'orders.pay': 'limited' });
    expect(limited).toBe('L4');
    // Temoin : le meme droit en entier donne L1c.
    expect(moneyReadLevel({ ...NO_LEVELS, 'orders.pay': 'full' })).toBe('L1c');
  });

  it('un chef a qui le proprietaire donne reports.money passe L1 (temoin : sans reglage, L3)', () => {
    expect(level('chef')).toBe('L3');
    const boosted = getEffectiveLevels({
      postes: ['chef'],
      permission_overrides: { 'reports.money': true },
    });
    expect(moneyReadLevel(boosted)).toBe('L1');
  });

  it('reports.own seul donne L2, kitchen.track seul L3, et le plus haut droit gagne', () => {
    expect(moneyReadLevel({ ...NO_LEVELS, 'reports.own': 'full' })).toBe('L2');
    expect(moneyReadLevel({ ...NO_LEVELS, 'kitchen.track': 'full' })).toBe('L3');
    expect(moneyReadLevel({ ...NO_LEVELS, 'kitchen.track': 'full', 'orders.take': 'full' })).toBe(
      'L2',
    );
  });

  it('un serveur a qui on retire orders.take et reports.own tombe a L4', () => {
    const levels = getEffectiveLevels({
      postes: ['waiter'],
      permission_overrides: { 'orders.take': false, 'reports.own': false },
    });
    expect(moneyReadLevel(levels)).toBe('L4');
  });
});

describe('dashboardCounter', () => {
  const counter = (
    postes: MemberRights['postes'],
    overrides: NonNullable<MemberRights['permission_overrides']> = {},
  ) => dashboardCounter(getEffectiveLevels({ postes, permission_overrides: overrides }));

  it('chef, cuisinier : les tickets de cuisine', () => {
    expect(counter(['chef'])).toBe('kitchen');
    expect(counter(['cook'])).toBe('kitchen');
  });

  it('un chef a qui l on ajoute "Ses propres ventes" garde les tickets (il travaille a l ecran cuisine)', () => {
    expect(counter(['chef'], { 'reports.own': true })).toBe('kitchen');
  });

  it('serveur : ses commandes du jour', () => {
    expect(counter(['waiter'])).toBe('own');
  });

  it('serveur sans reports.own : aucun compteur (la base refuserait, jamais un zero affiche)', () => {
    expect(counter(['waiter'], { 'reports.own': false })).toBe('none');
  });

  it('un membre qui a la page Commandes et la cuisine (barman) compte ses commandes, pas les tickets', () => {
    expect(counter(['bartender'])).toBe('own');
  });

  it('aucun droit : aucun compteur', () => {
    expect(dashboardCounter(NO_LEVELS)).toBe('none');
  });
});
