import { describe, it, expect } from 'vitest';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';
import { ORDERS_PATH, canSeeNewOrder, orderLandingPath } from '../order-landing-path';

const niveaux = (poste: Poste) => getEffectiveLevels({ postes: [poste] });
const sansDroit = getEffectiveLevels({ postes: [] });

describe('orderLandingPath', () => {
  it('le cuisinier va a /kitchen (il n a plus la page Commandes)', () => {
    expect(orderLandingPath(niveaux('cook'))).toBe('/kitchen');
  });

  it('le serveur et le caissier vont a /orders (controle)', () => {
    expect(orderLandingPath(niveaux('waiter'))).toBe(ORDERS_PATH);
    expect(orderLandingPath(niveaux('cashier'))).toBe('/orders');
    expect(ORDERS_PATH).toBe('/orders');
  });

  it('le proprietaire garde /orders: ORDERS_VIEW passe avant la cuisine', () => {
    expect(orderLandingPath(niveaux('owner'))).toBe('/orders');
  });

  it('sans aucun droit: /service', () => {
    expect(orderLandingPath(sansDroit)).toBe('/service');
  });
});

describe('canSeeNewOrder', () => {
  it('vrai pour le cuisinier, le serveur, le caissier et le proprietaire', () => {
    for (const poste of ['cook', 'waiter', 'cashier', 'owner'] as const) {
      expect(canSeeNewOrder(niveaux(poste)), poste).toBe(true);
    }
  });

  it('faux sans aucun droit', () => {
    expect(canSeeNewOrder(sansDroit)).toBe(false);
  });

  it('un droit accorde par personne suffit, un droit seulement limite non', () => {
    const accorde = getEffectiveLevels({
      postes: [],
      permission_overrides: { 'kitchen.track': true },
    });
    expect(canSeeNewOrder(accorde)).toBe(true);
    expect(orderLandingPath(accorde)).toBe('/kitchen');

    const retire = getEffectiveLevels({
      postes: ['cook'],
      permission_overrides: { 'kitchen.track': false },
    });
    expect(canSeeNewOrder(retire)).toBe(false);
  });
});
