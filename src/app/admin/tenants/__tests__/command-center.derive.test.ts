import { describe, it, expect } from 'vitest';
import type { Tenant } from '@/types/command-center.types';
import {
  buildOverview,
  commonCurrency,
  deltaPercent,
  initialsFor,
  momentOf,
  windowStart,
  type DerivableOrder,
  type DerivablePayment,
  serviceClock,
} from '../command-center.derive';
import { buildAlerts } from '../command-center.alerts';
import { bucketChart } from '../command-center.chart';

// Douala = UTC+1, journee de service a 06:00 (05:00 UTC). "now" = 15 juin 14:00 locales.
const NOW = new Date('2026-06-15T13:00:00Z');

function tenant(id: string, over: Partial<Tenant> = {}): Tenant {
  return {
    id,
    slug: `slug-${id}`,
    name: `Tenant ${id}`,
    subscription_status: 'active',
    subscription_plan: 'pro',
    is_active: true,
    currency: 'XAF',
    timezone: 'Africa/Douala',
    service_day_start_hour: 6,
    ...over,
  };
}

let seq = 0;
function order(at: string, over: Partial<DerivableOrder> = {}): DerivableOrder {
  seq += 1;
  return {
    id: `o${seq}`,
    order_number: String(seq),
    total: 1000,
    status: 'delivered',
    created_at: at,
    tenant_id: 'a',
    ...over,
  };
}

function pay(at: string, amount: number, over: Partial<DerivablePayment> = {}): DerivablePayment {
  seq += 1;
  return {
    tenant_id: 'a',
    order_id: `o${seq}`,
    amount,
    status: 'completed',
    created_at: at,
    display_currency: 'XAF',
    ...over,
  };
}

describe('journee de service', () => {
  it('une vente de 02:00 appartient a la journee de la veille', () => {
    const at = momentOf(tenant('a'), NOW);
    // 15 juin 02:00 locales: avant la bascule de 06:00, donc journee du 14 (hier).
    expect(at('2026-06-15T01:00:00Z')).toBe('yesterday_later');
    expect(at('2026-06-15T05:00:00Z')).toBe('today');
  });

  it('compare a hier a la MEME heure', () => {
    const at = momentOf(tenant('a'), NOW);
    expect(at('2026-06-14T12:00:00Z')).toBe('yesterday');
    expect(at('2026-06-14T14:00:00Z')).toBe('yesterday_later');
    expect(at('2026-06-13T12:00:00Z')).toBe('before');
  });

  it('la fenetre de lecture remonte au debut le plus ancien', () => {
    const start = windowStart([tenant('a'), tenant('b', { service_day_start_hour: 0 })], 1, NOW);
    expect(start.toISOString()).toBe('2026-06-13T23:00:00.000Z');
  });
});

describe('buildOverview', () => {
  it('chiffre encaisse, commandes hors annulees, en attente, hier a la meme heure', () => {
    const { locations, totals } = buildOverview(
      [tenant('a'), tenant('b')],
      [
        order('2026-06-15T09:00:00Z', { status: 'pending' }),
        order('2026-06-15T09:00:00Z', { status: 'cancelled' }),
        order('2026-06-14T09:00:00Z'),
        order('2026-06-14T20:00:00Z'),
      ],
      [
        pay('2026-06-15T09:00:00Z', 5000),
        pay('2026-06-15T10:00:00Z', 1000, { status: 'refunded' }),
        pay('2026-06-14T09:00:00Z', 2000),
        pay('2026-06-14T20:00:00Z', 9000),
        pay('2026-06-15T09:00:00Z', 7000, { tenant_id: 'autre' }),
      ],
      NOW,
    );
    expect(locations.map((l) => l.tenant.id)).toEqual(['a', 'b']);
    expect(locations[0]).toMatchObject({
      revenue: 4000,
      revenue_yesterday: 2000,
      orders: 1,
      orders_yesterday: 1,
      pending: 1,
    });
    expect(totals.had_activity).toBe(true);
  });

  it('panier moyen = argent encaisse / commandes PAYEES, pas toutes les commandes', () => {
    const { totals } = buildOverview(
      [tenant('a')],
      [order('2026-06-15T09:00:00Z'), order('2026-06-15T09:00:00Z', { status: 'pending' })],
      [
        pay('2026-06-15T09:00:00Z', 3000, { order_id: 'x' }),
        pay('2026-06-15T09:30:00Z', 1000, { order_id: 'x' }),
        pay('2026-06-15T09:30:00Z', 2000, { order_id: 'y' }),
        // Remboursee en entier : ni montant, ni ticket (2 000 si elle comptait).
        pay('2026-06-15T09:30:00Z', 5000, { order_id: 'z' }),
        pay('2026-06-15T10:00:00Z', 5000, { order_id: 'z', status: 'refunded' }),
      ],
      NOW,
    );
    expect(totals.basket).toBe(3000);
    expect(totals.basket_yesterday).toBeNull();
  });

  it('devises differentes: pas de panier commun', () => {
    const { totals } = buildOverview(
      [tenant('a'), tenant('b', { currency: 'EUR' })],
      [],
      [pay('2026-06-15T09:00:00Z', 3000)],
      NOW,
    );
    expect(totals.basket).toBeNull();
  });

  it('hier = 0 : pas de pourcentage', () => {
    expect(deltaPercent(10, 0)).toBeNull();
    expect(deltaPercent(12, 10)).toBe(20);
  });
});

describe('buildAlerts', () => {
  it('retard selon les horloges de la liste des commandes, gel, expiration, hors ligne', () => {
    const alerts = buildAlerts(
      [
        tenant('a'),
        tenant('b', { subscription_status: 'frozen', is_active: false }),
        tenant('c', { subscription_status: 'cancelled', is_active: false }),
        tenant('d', { is_active: false }),
      ],
      [
        order('2026-06-15T12:50:00Z', { status: 'pending' }),
        order('2026-06-15T12:58:00Z', { status: 'pending' }),
        order('2026-06-15T12:50:00Z', { status: 'preparing' }),
        order('2026-06-15T10:00:00Z', { status: 'cancelled', id: 'annulee' }),
      ],
      NOW,
    );
    expect(alerts.map((a) => [a.kind, a.tenantId])).toEqual([
      ['late', 'a'],
      ['frozen', 'b'],
      ['expired', 'c'],
      ['offline', 'd'],
      ['cancelled', 'a'],
    ]);
    // 10 min en attente = retard (seuil 5 min); 10 min en preparation = non (15 min).
    expect(alerts[0]).toMatchObject({
      count: 1,
      href: '/sites/slug-a/admin/orders?status=pending',
    });
    expect(alerts[4].href).toBe('/sites/slug-a/admin/orders/annulee');
    expect(alerts[1].href).toBe('/sites/slug-b/admin/subscription');
  });
});

describe('bascule de journee', () => {
  it('une commande en attente d avant 06:00 reste en retard et en attente', () => {
    const built = buildOverview(
      [tenant('a')],
      [
        order('2026-06-15T04:50:00Z', { status: 'pending' }),
        order('2026-06-14T09:00:00Z', { status: 'cancelled' }),
      ],
      [],
      new Date('2026-06-15T05:10:00Z'),
    );
    expect(built.locations[0]).toMatchObject({ orders: 0, pending: 1 });
    const alerts = buildAlerts([tenant('a')], built.alertOrders, new Date('2026-06-15T05:10:00Z'));
    expect(alerts.map((a) => a.kind)).toEqual(['late']);
  });
});

describe('bucketChart', () => {
  it('un point par jour de service, par canal', () => {
    const points = bucketChart(
      [
        pay('2026-06-15T01:00:00Z', 1000, { service_type: 'takeaway' }),
        pay('2026-06-15T09:00:00Z', 2000, { service_type: 'dine_in' }),
        pay('2026-06-15T09:00:00Z', 500, { service_type: 'delivery' }),
        pay('2026-05-01T09:00:00Z', 999),
      ],
      [tenant('a')],
      '7d',
      NOW,
    );
    expect(points).toHaveLength(7);
    expect(points.at(-2)).toEqual({ date: '2026-06-14', surplace: 0, emporter: 1000 });
    expect(points.at(-1)).toEqual({ date: '2026-06-15', surplace: 2000, emporter: 500 });
  });
});

describe('aides', () => {
  it('devise commune et initiales', () => {
    expect(commonCurrency([{ currency: null }, { currency: 'xaf' }])).toBe('XAF');
    expect(commonCurrency([{ currency: 'XOF' }, { currency: 'XAF' }])).toBeNull();
    expect(initialsFor('Chez Awa')).toBe('CA');
  });
});

describe('fuseau inconnu du navigateur', () => {
  it('retombe sur le fuseau par defaut au lieu de lever une erreur', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    const bad = serviceClock({ timezone: 'posixrules', service_day_start_hour: 6 } as never);
    expect(bad.tz).toBe('Africa/Douala');
    expect(() =>
      windowStart([{ timezone: 'posixrules', service_day_start_hour: 6 } as never], 1, now),
    ).not.toThrow();
  });
});
