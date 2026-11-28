import { describe, it, expect } from 'vitest';
import { canOpenAdminSubPath, permissionForAdminSubPath } from '../admin-route-permissions';
import { getEffectiveLevels, NO_LEVELS } from '@/lib/permissions';

describe('canOpenAdminSubPath - orders', () => {
  it('cache les commandes a qui ne prend, ne suit ni n encaisse', () => {
    expect(canOpenAdminSubPath('/orders', NO_LEVELS)).toBe(false);
    expect(canOpenAdminSubPath('/orders/abc', NO_LEVELS)).toBe(false);
    const stripped = getEffectiveLevels({
      postes: ['waiter'],
      permission_overrides: { 'orders.take': false },
    });
    expect(canOpenAdminSubPath('/orders', stripped)).toBe(false);
  });

  it('les ouvre a qui detient un seul des trois droits (prendre, encaisser, lire l argent)', () => {
    expect(canOpenAdminSubPath('/orders', getEffectiveLevels({ postes: ['waiter'] }))).toBe(true);
    const payOnly = getEffectiveLevels({
      postes: ['cook'],
      permission_overrides: { 'orders.pay': true },
    });
    expect(canOpenAdminSubPath('/orders', payOnly)).toBe(true);
    const moneyOnly = getEffectiveLevels({
      postes: ['cook'],
      permission_overrides: { 'reports.money': true },
    });
    expect(canOpenAdminSubPath('/orders', moneyOnly)).toBe(true);
  });

  it('lot 2 : le cuisinier, avec kitchen.track seul, perd la page Commandes', () => {
    expect(canOpenAdminSubPath('/orders', getEffectiveLevels({ postes: ['cook'] }))).toBe(false);
    expect(canOpenAdminSubPath('/kitchen', getEffectiveLevels({ postes: ['cook'] }))).toBe(true);
  });

  it('garde l accueil ouvert a tout membre', () => {
    expect(canOpenAdminSubPath('', NO_LEVELS)).toBe(true);
  });
});

describe('canOpenAdminSubPath - rapports et Mes ventes (lot 2)', () => {
  const chef = getEffectiveLevels({ postes: ['chef'] });
  const cook = getEffectiveLevels({ postes: ['cook'] });
  const manager = getEffectiveLevels({ postes: ['manager'] });
  const waiter = getEffectiveLevels({ postes: ['waiter'] });

  it('/reports et /reports/advanced : le chef (reports.menu) entre, le cuisinier non', () => {
    for (const p of ['/reports', '/reports/advanced']) {
      expect(canOpenAdminSubPath(p, chef), p).toBe(true);
      expect(canOpenAdminSubPath(p, manager), p).toBe(true);
      expect(canOpenAdminSubPath(p, cook), p).toBe(false);
    }
  });

  it('/reports/venues exige reports.money : ferme au chef, ouvert au gerant', () => {
    expect(canOpenAdminSubPath('/reports/venues', chef)).toBe(false);
    expect(canOpenAdminSubPath('/reports/venues', manager)).toBe(true);
  });

  it('/my-sales exige reports.own : ouvert au serveur, ferme au chef', () => {
    expect(canOpenAdminSubPath('/my-sales', waiter)).toBe(true);
    expect(canOpenAdminSubPath('/my-sales', chef)).toBe(false);
    expect(permissionForAdminSubPath('/my-sales')).toBe('reports.own');
  });
});
