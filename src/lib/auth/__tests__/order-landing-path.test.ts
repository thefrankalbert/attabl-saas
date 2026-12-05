import { describe, it, expect } from 'vitest';
import { getEffectiveLevels } from '@/lib/permissions';
import type { Poste } from '@/types/permission.types';
import {
  ORDERS_AWAITING_VALIDATION_PATH,
  ORDERS_PATH,
  alertLandingPath,
  canSeeNewOrder,
  orderLandingPath,
} from '../order-landing-path';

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

describe('alertLandingPath (S2: commande a valider)', () => {
  it('commande a valider: le serveur et le gerant vont a la page Commandes', () => {
    expect(alertLandingPath(ORDERS_AWAITING_VALIDATION_PATH, niveaux('waiter'))).toBe(
      ORDERS_AWAITING_VALIDATION_PATH,
    );
    expect(alertLandingPath(ORDERS_AWAITING_VALIDATION_PATH, niveaux('manager'))).toBe(
      '/orders#a-valider',
    );
  });

  it('commande a valider: jamais vers un refus pour qui n ouvre pas Commandes', () => {
    expect(alertLandingPath(ORDERS_AWAITING_VALIDATION_PATH, niveaux('cook'))).toBe('/kitchen');
  });

  it('temoin: nouvelle commande, le cuisinier va toujours a son ecran', () => {
    expect(alertLandingPath(ORDERS_PATH, niveaux('cook'))).toBe('/kitchen');
    expect(alertLandingPath(ORDERS_PATH, niveaux('owner'))).toBe('/orders');
  });

  it('un autre lien est rendu tel quel', () => {
    expect(alertLandingPath('/settings', niveaux('cook'))).toBe('/settings');
  });
});
