import { describe, it, expect } from 'vitest';
import { orderStatusClock } from '../orders-table.constants';

const NOW = new Date('2026-12-05T12:00:00.000Z').getTime();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe('orderStatusClock', () => {
  it('en attente: depuis la commande, orange des 5 min, rouge des 10', () => {
    expect(orderStatusClock({ status: 'pending', created_at: ago(2) }, NOW)).toEqual({
      kind: 'pending',
      minutes: 2,
      tone: 'muted',
    });
    expect(orderStatusClock({ status: 'pending', created_at: ago(5) }, NOW).tone).toBe('warn');
    expect(orderStatusClock({ status: 'pending', created_at: ago(10) }, NOW).tone).toBe('urgent');
  });

  it('en preparation: "commandee il y a", seuils 15 et 30 min', () => {
    expect(orderStatusClock({ status: 'preparing', created_at: ago(12) }, NOW)).toEqual({
      kind: 'placed',
      minutes: 12,
      tone: 'muted',
    });
    expect(orderStatusClock({ status: 'preparing', created_at: ago(15) }, NOW).tone).toBe('warn');
    expect(orderStatusClock({ status: 'preparing', created_at: ago(30) }, NOW).tone).toBe('urgent');
  });

  it('prete: comptee depuis ready_at (pas la commande), en retard des 3 min', () => {
    const clock = orderStatusClock({ status: 'ready', created_at: ago(40), ready_at: ago(4) }, NOW);
    expect(clock).toEqual({ kind: 'ready', minutes: 4, tone: 'warn' });
    expect(
      orderStatusClock({ status: 'ready', created_at: ago(40), ready_at: ago(1) }, NOW).tone,
    ).toBe('muted');
  });

  it('prete sans ready_at: "commandee il y a" avec les seuils de la commande (jamais NaN)', () => {
    expect(orderStatusClock({ status: 'ready', created_at: ago(8), ready_at: null }, NOW)).toEqual({
      kind: 'placed',
      minutes: 8,
      tone: 'muted',
    });
    expect(
      orderStatusClock({ status: 'ready', created_at: ago(20), ready_at: null }, NOW).tone,
    ).toBe('warn');
  });

  it('statuts historiques: confirmed comme pending, served comme delivered', () => {
    const confirmed = { status: 'confirmed', created_at: ago(5) } as unknown as Parameters<
      typeof orderStatusClock
    >[0];
    expect(orderStatusClock(confirmed, NOW)).toEqual(
      orderStatusClock({ status: 'pending', created_at: ago(5) }, NOW),
    );
    const served = { status: 'served', created_at: ago(90) } as unknown as Parameters<
      typeof orderStatusClock
    >[0];
    expect(orderStatusClock(served, NOW)).toEqual({ kind: 'ago', minutes: 90, tone: 'muted' });
  });

  it('servie et annulee: l age de la commande, sans couleur', () => {
    for (const status of ['delivered', 'cancelled'] as const) {
      expect(orderStatusClock({ status, created_at: ago(500) }, NOW)).toEqual({
        kind: 'ago',
        minutes: 500,
        tone: 'muted',
      });
    }
  });

  it('une horloge en avance sur le serveur ne donne jamais un delai negatif', () => {
    expect(orderStatusClock({ status: 'pending', created_at: ago(-3) }, NOW).minutes).toBe(0);
  });
});
